// 주문 = '일어난 일(이벤트)'의 기록. 손님·사장님이 하는 모든 동작(승인, 수정 제안, 시안, 채팅…)이 이벤트 하나로 쌓이고,
// 같은 이벤트를 상대 폰에도 보내(lib/live.js) 양쪽 화면이 똑같이 바뀐다. 이벤트 목록이 곧 대화방이다.
import { estimate, ruleCheck, verdictOf } from './price.js';
import { setState, getState } from './state.js';
import { orderNo, today, addDays, ymd, rng, pick, won, fmtDate } from './util.js';
import { canOrderInApp, shopToStore } from './stores.js';
import { QUICK_TEXTS, sizeOf, designOf, creamOf, optName, TEXT_COLORS, FONTS, FLAVORS, RICE_FLAVORS } from '../data/catalog.js';
import { SAMPLE_PORTFOLIO } from '../data/examples.js';
import { askUnread } from './asks.js';
import { textPosLine, ADDONS } from './shopMenu.js';

// 진행 5단계: 요청 → 확정 → 결제 → 제작 → 픽업 (step 은 0부터: 0 요청 · 1 확정 · 2 결제 · 3 제작 · 4 픽업)
// paying = 손님이 결제 방법을 골랐다(현금 이체 '입금했어요' 또는 '픽업 때 카드') · paid = 입금 확인(제작 시작 전)
export const STEPS = ['요청', '확정', '결제', '제작', '픽업'];
export const STATUS = {
  requested: { name: '사장님 확인 중', tone: 'warn', step: 0 },
  change: { name: '수정 제안 도착', tone: 'warn', step: 0 },
  confirmed: { name: '주문 확정 · 결제 방법 고르기', tone: 'ok', step: 1 },
  paying: { name: '결제 대기', tone: 'warn', step: 2 },
  paid: { name: '입금 확인', tone: 'ok', step: 2 },
  proof: { name: '시안 확인 요청', tone: 'warn', step: 3 },
  making: { name: '제작 중', tone: 'ok', step: 3 },
  ready: { name: '픽업 대기', tone: 'ok', step: 4 },
  done: { name: '픽업 완료', tone: 'mute', step: 5 },
  declined: { name: '주문 불가', tone: 'danger', step: -1 },
  canceled: { name: '취소됨', tone: 'mute', step: -1 },
  external: { name: '가게에 직접 전달', tone: 'mute', step: 0 },
};
// 지금 몇 단계인지 (수정 제안을 주고받는 중이면 제안 전 단계)
export const stepOf = (o) => { const s = o?.status === 'change' ? o.changeFrom || 'requested' : o?.status; return STATUS[s]?.step ?? 0; };
export const OWNER_NAME = { requested: '새 요청', change: '수정 주고받는 중', confirmed: '확정 · 결제 전', paying: '결제 확인 필요', paid: '입금 확인', proof: '시안 확인 중', making: '제작 중', ready: '픽업 대기', done: '완료', declined: '거절', canceled: '취소' };
// 확정 뒤 픽업 전까지 (진행 중인 주문)
export const LIVE = ['confirmed', 'paying', 'paid', 'proof', 'making', 'ready'];
export const ACTIVE = ['requested', 'change', ...LIVE];
export const SALES = [...LIVE, 'done'];
const NEXT = { paid: 'making', making: 'ready', ready: 'done' };
export const nextStatus = (s) => NEXT[s];
export const NEXT_LABEL = { paid: '제작 시작', making: '픽업 준비 완료', ready: '픽업 완료' };
export const PAY_NAME = { transfer: '현금 이체', card: '카드(픽업 때)' };
// 옛 상태 값을 새 단계로 (예전에 저장된 주문: 확정 + 예약금 입금 = '입금 확인')
export function upgradeOrder(o) {
  if (!o || typeof o !== 'object') return o;
  if (o.status === 'confirmed' && o.paid && !o.payMethod) return { ...o, status: 'paid' };
  return o;
}

const evId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const mkEvent = (t, by, payload = {}) => ({ id: evId(), t, by, at: new Date().toISOString(), ...payload });

// 이벤트 하나를 주문에 반영 (같은 이벤트가 두 번 와도 한 번만)
export function applyEvent(o, ev) {
  if (!ev?.id || o.ev?.some((e) => e.id === ev.id)) return o;
  const n = { ...o, ev: [...(o.ev || []), ev].sort((a, b) => a.at.localeCompare(b.at)) };
  switch (ev.t) {
    case 'auto': case 'approve': n.status = 'confirmed'; n.finalPrice = ev.price ?? n.est?.lo ?? null; n.proposedPrice = null; break;
    // 수정 제안: 사장님·손님 누구나 보낼 수 있고, 상대가 '이대로 확정'하면 그 안으로 확정된다 (주고받은 횟수 = round)
    case 'change':
      n.changeFrom = o.status === 'change' ? o.changeFrom || 'requested' : o.status;
      n.status = 'change'; n.proposedPrice = ev.price ?? null; n.proposedEst = ev.est || null; n.proposedPatch = ev.patch || null; n.proposedBy = ev.by || 'o'; n.changeRound = (o.changeRound || 0) + 1;
      n.custOk = false; n.redo = null;
      break;
    // 12/07 수정 흐름: 사장님이 고친 주문서 → 손님 '확인했어요'(cok) → 사장님 최종 승인(accept) / 손님 '다시 고쳐 주세요'(cfix) → 사장님이 다시 고침
    case 'cok': if (o.status === 'change') { n.custOk = true; n.redo = null; } break;
    case 'cfix': if (o.status === 'change') { n.custOk = false; n.redo = ev.msg || '다시 고쳐 주세요'; } break;
    case 'decline': n.status = 'declined'; break;
    case 'accept': { // 상대가 보낸 마지막 안을 확정 → 주문 내용·금액이 그대로 바뀐다
      n.custOk = false; n.redo = null; n.finalAt = ev.at;
      const from = o.changeFrom || 'requested';
      n.status = ['requested', 'change', 'external'].includes(from) ? 'confirmed' : from;
      n.finalPrice = n.proposedPrice ?? (n.proposedEst && !n.finalPrice ? n.proposedEst.lo : null) ?? n.finalPrice ?? n.est?.lo ?? null; n.proposedPrice = null;
      if (n.proposedEst) n.est = n.proposedEst;
      if (n.proposedPatch) n.o = { ...n.o, ...n.proposedPatch };
      n.proposedPatch = null; n.proposedEst = null; n.proposedBy = null; n.changeFrom = null;
      break;
    }
    // 결제 (실제 결제는 하지 않음): 손님이 방법을 고른다 → 사장님이 입금 확인 · 제작 시작
    case 'paymethod': n.payMethod = ev.method; if (ev.method === 'card' || ev.sent) n.status = 'paying'; break;
    case 'payok': n.status = 'making'; n.paid = n.payMethod !== 'card'; break;
    // 장부만 고치기 (픽업 끝난 주문 · 사장님 기기에만 — 손님에게 보내지 않는다)
    case 'ledit': n.o = { ...n.o, ...(ev.patch || {}) }; if (ev.price != null) n.finalPrice = ev.price; break;
    case 'revise': n.o = { ...n.o, ...(ev.patch || {}) }; if (ev.est) n.est = ev.est; n.prevPrice = n.finalPrice ?? n.prevPrice ?? null; n.finalPrice = null; n.status = 'requested'; break;
    case 'proof': n.status = 'proof'; n.proofImg = ev.img || null; n.needProof = false; break;
    case 'proofok': n.status = 'making'; break;
    case 'prooffix': n.status = 'making'; n.needProof = true; break;
    case 'advance': if (ev.to) n.status = ev.to; break;
    case 'paid': n.paid = !!ev.paid; if (n.paid && n.status === 'confirmed') n.status = 'paid'; break;
    case 'cancel': n.status = 'canceled'; break;
    case 'review': n.review = { stars: ev.stars, text: ev.text, at: ev.at }; break;
    case 'img': n.imgs = { ...(n.imgs || {}), [ev.key]: ev.d }; n.ev = n.ev.filter((e) => e.id !== ev.id).concat([{ id: ev.id, t: 'img', by: ev.by, at: ev.at, key: ev.key }]).sort((a, b) => a.at.localeCompare(b.at)); break;
    default: break; // request, msg
  }
  return n;
}

// 대화방에 보이는 글
export function evText(ev, o) {
  const p = (v) => (v != null ? won(v) : '');
  switch (ev.t) {
    case 'request': return o?.gift ? `${o.gift.to}님께 보내는 선물 주문서를 보냈어요` : '주문 요청서를 보냈어요';
    case 'auto': return `사장님이 정해 둔 규칙 안이라 바로 확정됐어요 · ${p(ev.price)}`;
    case 'approve': return ev.msg || `주문되었습니다 · 최종 ${p(ev.price)}`;
    case 'change': return `${ev.by === 'c' ? '손님이 주문서 수정을 요청했어요. 확인해 주세요' : '사장님이 주문서를 고쳤어요. 확인해 주세요'}${ev.msg ? `\n“${ev.msg}”` : ''}${ev.changes?.length ? `\n바뀌는 점: ${ev.changes.map((c) => `${c.k} ${c.from} → ${c.to}`).join(', ')}` : ''}${ev.price != null ? `\n최종 금액 ${p(ev.price)}` : ''}`;
    case 'decline': return ev.msg || '죄송해요, 이번 주문은 어려워요.';
    case 'accept': return ev.final ? '사장님이 최종 승인했어요 · 고친 주문서로 확정됐어요' : ev.by === 'o' ? '사장님이 고친 주문서로 확정했어요' : '고친 주문서로 확정했어요';
    case 'cok': return '고친 주문서 확인했어요. 이대로 해 주세요';
    case 'cfix': return `이 주문서로는 아직 아니에요. 다시 고쳐 주세요${ev.msg ? `\n“${ev.msg}”` : ''}`;
    case 'paymethod': return ev.method === 'card' ? '픽업할 때 카드로 결제할게요' : ev.sent ? '현금 이체로 입금했어요' : '현금 이체로 낼게요';
    case 'payok': return o?.payMethod === 'card' ? '제작을 시작할게요 (결제는 픽업 때 카드로)' : '입금이 확인됐어요. 제작을 시작할게요';
    case 'revise': return `주문 내용을 바꾸고 싶어요${ev.summary ? ` — ${ev.summary}` : ''}${ev.msg ? `\n${ev.msg}` : ''}`;
    case 'proof': return ev.msg || '제작 전 시안이에요. 확인 부탁드려요!';
    case 'proofok': return '시안 좋아요! 이대로 만들어 주세요';
    case 'prooffix': return `시안 수정 부탁드려요${ev.tags?.length ? ` — ${ev.tags.join(', ')}` : ''}${ev.msg ? `\n${ev.msg}` : ''}`;
    case 'advance': return { making: '제작을 시작할게요', ready: `케이크가 다 됐어요.${o?.o?.time ? ` ${o.o.time}에 오세요` : ' 픽업하러 오세요'}`, done: '픽업 완료 · 맛있게 드세요!' }[ev.to] || '';
    case 'paid': return ev.by === 'c' ? `${ev.method || '간편결제'}로 ${p(ev.amount)} 결제했어요 (체험용 가상 결제)` : ev.paid ? '예약금 입금을 확인했어요. 고맙습니다!' : '입금 확인을 취소했어요';
    case 'cancel': return '주문을 취소했어요';
    case 'review': return `후기를 남겼어요 ${'★'.repeat(ev.stars || 5)}`;
    case 'ledit': return `장부를 고쳤어요 (사장님만 보여요)${ev.changes?.length ? ` · ${ev.changes.map((c) => `${c.k} ${c.from} → ${c.to}`).join(', ')}` : ''}`;
    case 'msg': return ev.text || '';
    case 'kakao': return '카톡으로 받은 주문을 사장님이 직접 넣었어요';
    case 'img': return '';
    default: return '';
  }
}
export const isSystemish = (ev) => ['auto', 'advance', 'paid', 'request', 'cancel', 'review', 'accept', 'proofok', 'kakao', 'paymethod', 'payok', 'ledit'].includes(ev.t);
const NOTI = { // 이벤트 → [알림 종류, 제목]
  request: ['status', '새 주문 요청'], auto: ['status', '주문 자동 확정'], approve: ['status', '주문되었습니다'], change: ['status', '사장님 수정 제안'], decline: ['status', '주문이 어렵대요'],
  accept: ['status', '손님이 제안을 수락했어요'], cok: ['status', '손님이 고친 주문서를 확인했어요 · 최종 승인해 주세요'], cfix: ['status', '손님이 다시 고쳐 달래요'], revise: ['status', '손님이 주문 수정을 요청했어요'], proof: ['proof', '시안이 도착했어요'], proofok: ['proof', '손님이 시안을 승인했어요'], prooffix: ['proof', '손님이 시안 수정을 요청했어요'],
  advance: ['status', '주문 진행 소식'], paid: ['status', '입금 확인'], cancel: ['status', '손님이 주문을 취소했어요'], review: ['status', '새 후기'], msg: ['chat', '새 메시지'], img: ['chat', '사진이 도착했어요'],
};
const ADV = { making: '제작을 시작할게요', ready: '케이크가 다 됐어요', done: '픽업 완료 · 맛있게 드세요' };
// 알림 제목 (받는 사람에 따라 다르게): role = 'c' 손님 | 'o' 사장님
export function notiOf(ev, role, o) {
  const who = o?.customer?.name ? `${o.customer.name.slice(0, 1)}○○님` : '손님';
  if (['approve', 'auto', 'accept'].includes(ev.t)) {
    const conf = !o || ['confirmed', 'requested', 'change'].includes(o.status);
    if (role === 'c') return ['status', conf ? '주문이 확정됐어요 · 결제 방법을 골라 주세요' : '고친 주문서로 확정됐어요'];
    return ['status', ev.t === 'accept' ? `${who}이 고친 주문서로 확정했어요` : '주문이 확정됐어요'];
  }
  if (ev.t === 'change') return ['status', ev.by === 'c' ? '손님이 주문서 수정을 요청했어요. 확인해 주세요' : '사장님이 주문서를 고쳤어요. 확인해 주세요'];
  if (ev.t === 'cok') return ['status', `${who}이 고친 주문서를 확인했어요 · 최종 승인해 주세요`];
  if (ev.t === 'paymethod') return ['status', ev.method === 'card' ? `${who}이 카드(픽업 때)를 골랐어요` : ev.sent ? `${who}이 입금했대요` : `${who}이 현금 이체를 골랐어요`];
  if (ev.t === 'payok') return ['status', o?.payMethod === 'card' ? '제작을 시작할게요' : '입금이 확인됐어요. 제작을 시작할게요'];
  if (ev.t === 'advance' && ev.to === 'ready') return ['status', `케이크가 다 됐어요${o?.o?.time ? `. ${o.o.time}에 오세요` : ''}`];
  if (ev.t === 'advance' && ADV[ev.to]) return ['status', ADV[ev.to]];
  return NOTI[ev.t] || ['status', '주문 소식'];
}

// 이 기기에서 그 주문의 손님/사장님 역할을 맡고 있나?
export const sideOf = (o, s = getState()) => ({ c: !!o.mine, o: !!s.shop && s.shop.id === o.storeId });
const counts = (e, role) => e.by !== role && e.t !== 'img' && e.t !== 'ledit'; // 안 읽은 수에 넣는 것 (장부 고치기는 빼기)
export const unreadOf = (o, role) => Math.max(0, (o.ev || []).filter((e) => counts(e, role)).length - (o.seen?.[role] || 0));
export const unreadTotal = (s, role) => s.orders.filter((o) => (role === 'c' ? o.mine : s.shop && o.storeId === s.shop.id)).reduce((a, o) => a + (unreadOf(o, role) > 0 ? 1 : 0), 0)
  + (s.asks || []).filter((a) => (role === 'c' ? a.mine : s.shop && a.storeId === s.shop.id) && askUnread(a, role) > 0).length; // 가게 문의(주문 전 대화)
export const markSeen = (id, role) => setState((s) => {
  const o = s.orders.find((x) => x.id === id); if (!o) return s;
  const cnt = (o.ev || []).filter((e) => counts(e, role)).length;
  if ((o.seen?.[role] || 0) === cnt) return s;
  return { ...s, orders: s.orders.map((x) => (x.id === id ? { ...x, seen: { ...(x.seen || {}), [role]: cnt } } : x)) };
});

// ── 동작 실행: 이 기기에 반영 → (다른 폰이 있으면) 전송 → 알림 ──
let transport = null; // live.js 가 연결해 준다 (순환 참조 피하기)
export const setTransport = (t) => { transport = t; };
export function act(orderId, by, t, payload = {}) {
  const ev = mkEvent(t, by, payload);
  let order = null;
  setState((s) => ({ ...s, orders: s.orders.map((o) => { if (o.id !== orderId) return o; order = applyEvent(o, ev); return order; }) }));
  if (order) transport?.onLocalEvent(order, ev);
  return ev;
}

export function createOrder(store, o, customer, gift = null) {
  const st = getState();
  const est = estimate(store, o);
  const checks = ruleCheck(store, o, { orders: st.orders });
  const v = verdictOf(checks);
  const inApp = canOrderInApp(store);
  const auto = inApp && store.ops?.autoConfirm && v.ok && est.exact;
  const { refPhoto, ...oo } = o;
  let order = {
    id: orderNo(), storeId: store.id, storeName: store.name, createdAt: new Date().toISOString(),
    status: inApp ? 'requested' : 'external', o: oo, customer, gift, est, checks, finalPrice: null, ev: [], imgs: refPhoto ? { ref: refPhoto } : {}, mine: true, seen: {},
  };
  order = applyEvent(order, mkEvent('request', 'c'));
  if (auto) order = applyEvent(order, { ...mkEvent('auto', 's', { price: est.lo }), at: new Date(Date.now() + 5).toISOString() });
  order.seen = { c: order.ev.filter((e) => e.by !== 'c').length };
  setState((s) => ({ ...s, orders: [order, ...s.orders] }));
  transport?.onNewOrder(order, store);
  return order;
}

// 사장님: 카톡으로 받은 주문을 직접 넣기 → 바로 '확정' (종이 주문서 · 오늘 픽업 · 장부에 들어간다)
export function createKakaoOrder(shop, o, customer, price) {
  const store = shopToStore(shop, 'partner');
  const est = estimate(store, o);
  let order = { id: orderNo(), storeId: shop.id, storeName: shop.name, createdAt: new Date().toISOString(), status: 'confirmed', o, customer, est, checks: [], finalPrice: price ?? est.lo, ev: [], imgs: {}, seen: { o: 0 }, src: 'kakao' };
  order = applyEvent(order, mkEvent('kakao', 'o'));
  setState((s) => ({ ...s, orders: [order, ...s.orders] }));
  return order;
}
// 손님이 주문 내용을 고칠 때: 무엇이 어떻게 바뀌었나 (종이 주문서 아래 '변경 기록')
export function changeList(before, patch) {
  const out = [];
  const add = (k, a, b) => { if (b != null && a !== b) out.push({ k, from: a ?? '', to: b }); };
  if (patch.text != null) add('문구', before.noText ? '문구 없음' : before.text, patch.noText ? '문구 없음' : patch.text);
  if (patch.cream) add('크림', creamOf(before.cream).name, creamOf(patch.cream).name);
  if (patch.textColor) add('글씨 색', optName(TEXT_COLORS, before.textColor), optName(TEXT_COLORS, patch.textColor));
  if (patch.font) add('글씨체', optName(FONTS, before.font), optName(FONTS, patch.font));
  if (patch.size) add('크기', sizeOf(before.size).name, sizeOf(patch.size).name);
  if (patch.design) add('디자인', designOf(before.design).name, designOf(patch.design).name);
  if (patch.plateText != null) add('판 문구', before.plateText || '없음', patch.plateText || '없음');
  if (['textPos', 'textSpot', 'textSize', 'textShape', 'plateSide'].some((k) => k in patch)) add('문구 위치', textPosLine(before) || '윗면', textPosLine({ ...before, ...patch }) || '윗면');
  if (patch.flavor && patch.flavor !== before.flavor) add('맛', before.flavorName || optName([...FLAVORS, ...RICE_FLAVORS], before.flavor), patch.flavorName || optName([...FLAVORS, ...RICE_FLAVORS], patch.flavor));
  if (patch.addons) { const nm = (l) => (l || []).map((id) => ADDONS.find((a) => a.id === id)?.name || id).join(', ') || '없음'; add('추가 옵션', nm(before.addons), nm(patch.addons)); }
  if (patch.request != null) add('메모', before.request || '없음', patch.request || '없음');
  if (patch.date || patch.time) add('픽업', `${fmtDate(before.date)} ${before.time}`, `${fmtDate(patch.date || before.date)} ${patch.time || before.time}`);
  return out;
}
// 손님이 주문 내용을 고칠 때: 바뀐 점 요약
export function diffSummary(before, patch) {
  const out = [];
  if (patch.text != null && patch.text !== before.text) out.push(`문구 “${patch.text}”`);
  if (patch.cream && patch.cream !== before.cream) out.push(`크림 ${creamOf(patch.cream).name}`);
  if (patch.textColor && patch.textColor !== before.textColor) out.push(`글씨 ${optName(TEXT_COLORS, patch.textColor)}`);
  if (patch.font && patch.font !== before.font) out.push(`글씨체 ${optName(FONTS, patch.font)}`);
  if (patch.size && patch.size !== before.size) out.push(`크기 ${sizeOf(patch.size).name}`);
  if (patch.design && patch.design !== before.design) out.push(`디자인 ${designOf(patch.design).name}`);
  if ((patch.date && patch.date !== before.date) || (patch.time && patch.time !== before.time)) out.push(`픽업 ${fmtDate(patch.date || before.date)} ${patch.time || before.time}`);
  return out.join(', ');
}

// 엑셀(CSV) 내보내기
// avg: 월별 장부용 — '금액' · '평균 단가' 열을 붙이고 맨 아래에 합계 줄 (평균 단가는 합계 줄에)
export function ordersCSV(list, { avg = false } = {}) {
  const head = ['주문번호', '상태', '픽업일', '픽업시간', '주문자', '연락처', '크기', '모양', '디자인', '맛', '크림색', '문구', '글씨체', '장식·추가', '판 문구', '요청사항', '알레르기', '예상가(최소)', '예상가(최대)', '확정가', '예약금 입금', '결제 방법', '접수일시'];
  if (avg) head.push('금액', '평균 단가');
  const amt = (o) => o.finalPrice ?? o.est?.lo ?? 0;
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map((o) => {
    const r = [o.id, STATUS[o.status]?.name || o.status, o.o.date, o.o.time, o.customer?.name, o.customer?.phone, sizeOf(o.o.size).name, o.o.shape, o.o.design, o.o.flavorName || o.o.flavor, o.o.cream, o.o.noText ? '' : o.o.text, o.o.font, [...(o.o.toppings || []), ...(o.o.extras || [])].join(' '), o.o.plateText, o.o.request, o.o.allergy, o.est?.lo, o.est?.hi, o.finalPrice, o.paid ? 'O' : '', PAY_NAME[o.payMethod] || '', o.createdAt];
    if (avg) r.push(amt(o), '');
    return r;
  });
  if (avg && list.length) {
    const tot = list.reduce((a, o) => a + amt(o), 0);
    const r = head.map(() => '');
    r[0] = `합계 ${list.length}건`; r[head.length - 2] = tot; r[head.length - 1] = Math.round(tot / list.length / 100) * 100;
    rows.push(r);
  }
  return '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
}
export function downloadText(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// 예시 주문 (사장님 화면을 둘러볼 때만 — '예시'라고 표시되고 언제든 지울 수 있다)
const NAMES = ['김서연', '이도윤', '박지민', '최예린', '정하준', '강수아', '조민준', '윤채원', '장서준', '임지아', '한유진', '오시우', '서다은', '신현우', '권나윤', '배지호'];
export function makeSampleOrders(shop) {
  const store = shopToStore(shop, 'partner');
  const sizes = Object.entries(shop.menu.sizes).filter(([, p]) => p != null).map(([k]) => k);
  const picks = (shop.portfolio || []).filter((p) => !p.work && (p.src || p.design)); // 가게 대표 디자인을 고른 주문처럼
  const r = rng(20261116);
  const t0 = today();
  const out = [];
  const mk = (dayOffset, status, opts = {}) => {
    let d = addDays(t0, dayOffset);
    if (shop.ops.closedDays.includes(d.getDay())) d = addDays(d, dayOffset >= 0 ? 1 : -1);
    const o = {
      shape: pick(['round', 'round', 'heart', 'square'], r), size: pick(sizes.length ? sizes : ['h1'], r),
      design: pick(['simple', 'vintage', 'heartdots', 'flower', 'character', 'photo', 'drip', 'simple'], r),
      cream: pick(['white', 'pink', 'lavender', 'butter', 'mint', 'sky', 'peach', 'cocoa'], r),
      flavor: pick(['vanilla', 'choco', 'strawberry', 'earlgrey', 'vanilla'], r), text: pick(QUICK_TEXTS, r), noText: false,
      font: pick(['jua', 'pen', 'gaegu', 'melody'], r), textColor: pick(['berry', 'choco', 'navy'], r),
      toppings: r() > 0.55 ? [pick(['cherry', 'pearl', 'sprinkle', 'ribbon', 'strawberry'], r)] : [], extras: r() > 0.5 ? ['candle'] : [],
      date: ymd(d), time: pick(['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'], r), request: opts.request || '', allergy: opts.allergy || '',
      ...(picks.length ? (() => { const p = pick(picks, r); const { size, ...rest } = p.opt || {}; return { pickId: p.id, pickName: p.caption, ...rest, ...(size && sizes.includes(size) ? { size } : {}) }; })() : {}),
      ...opts.o,
    };
    const est = estimate(store, o);
    const created = addDays(d, -(2 + Math.floor(r() * 4))); created.setHours(9 + Math.floor(r() * 12), Math.floor(r() * 60));
    const at = (min) => new Date(created.getTime() + min * 60000).toISOString();
    let order = {
      id: `DC-${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${1000 + Math.floor(r() * 9000)}`,
      storeId: shop.id, storeName: shop.name, createdAt: created.toISOString(), status: 'requested', o, customer: { name: pick(NAMES, r), phone: `010-0000-${String(1000 + Math.floor(r() * 9000))}` },
      est, checks: [], finalPrice: null, ev: [], imgs: {}, sample: true, seen: {},
    };
    const push = (t, by, min, payload) => { order = applyEvent(order, { id: order.id + t + min, t, by, at: at(min), ...payload }); };
    push('request', 'c', 0);
    const price = est.lo + (r() > 0.8 ? 2000 : 0);
    if (status === 'change') {
      const patch = opts.patch || null;
      push('change', 'o', 40, { price: est.lo + 3000, patch, changes: patch ? changeList(o, patch) : [], msg: opts.chgMsg || '캐릭터는 비슷한 느낌으로 바꿔 그려 드려요. 3,000원이 추가돼요.', round: 1 });
      if (opts.redo) push('cfix', 'c', 120, { msg: opts.redo });
      if (opts.cok) push('cok', 'c', 150);
    }
    else if (status === 'canceled') push('cancel', 'c', 90);
    else if (status !== 'requested') {
      if (r() < 0.45) push('auto', 's', 1, { price }); else push('approve', 'o', 8 + Math.floor(r() * 170), { price, msg: '주문 잘 받았어요! 미리보기 그대로 만들어 드릴게요 :)' });
      if (status === 'paying') push('paymethod', 'c', 200, { method: r() > 0.5 ? 'card' : 'transfer', sent: true });
      else if (['paid', 'proof', 'making', 'ready', 'done'].includes(status) || (status !== 'confirmed' && r() > 0.5)) push('paid', 'o', 300, { paid: true });
      if (status === 'proof') push('proof', 'o', 400, { msg: '이런 느낌으로 그릴게요. 확인 부탁드려요!' });
      if (['making', 'ready', 'done'].includes(status)) push('advance', 'o', 900, { to: 'making' });
      if (['ready', 'done'].includes(status)) push('advance', 'o', 1500, { to: 'ready' });
      if (status === 'done') { push('advance', 'o', 1700, { to: 'done' }); if (r() > 0.45) push('review', 'c', 2400, { stars: r() > 0.25 ? 5 : 4, text: pick(['미리보기랑 똑같이 나와서 놀랐어요!', '글씨가 너무 예뻐요', '가격을 미리 알 수 있어서 좋았어요', '사장님 답장이 빨라요', '친구가 엄청 좋아했어요'], r) }); }
    }
    order.seen = { o: order.ev.filter((e) => e.by !== 'o').length - (['requested'].includes(order.status) ? 1 : 0) };
    out.push(order);
  };
  // 12/07: 확인용 예시를 길고 다양하게 — 지난 두 달 완료·취소 + 앞으로 5주 동안 새 요청·수정 중·진행 중 (달력 색 확인용)
  for (let i = 0; i < 40; i++) mk(-1 - Math.floor(r() * 60), r() > 0.07 ? 'done' : 'canceled');
  mk(0, 'ready'); mk(0, 'ready'); mk(0, 'making'); mk(1, 'making'); mk(1, 'paid'); mk(2, 'confirmed'); mk(2, 'paying');
  mk(3, 'proof', { o: { design: 'character' } }); mk(4, 'confirmed'); mk(5, 'paying'); mk(6, 'making'); mk(8, 'confirmed'); mk(10, 'paid');
  mk(12, 'confirmed', { o: { text: '할머니 팔순을 축하드려요 ♥ 오래오래 건강하세요' }, request: '글씨가 길어서 두 줄로 나눠 주세요. 할머니가 분홍색을 좋아하셔서 크림은 연분홍으로, 테두리는 진주 장식으로 부탁드려요.' });
  mk(15, 'paid'); mk(19, 'confirmed'); mk(24, 'paying'); mk(30, 'confirmed');
  mk(3, 'requested', { request: '글씨를 조금 크게 해 주세요' });
  mk(5, 'requested', { o: { design: 'character', text: '우리 강아지 생일' }, request: '강아지 사진 보내드릴게요, 비슷하게 그려 주세요. 귀는 갈색이고 눈 주변만 하얀색이에요. 너무 귀엽게 말고 실제랑 비슷하게 부탁드려요!' });
  mk(7, 'requested', { o: { text: '수고했어 우리 팀 🎉' }, request: '회사 회식용이라 2호 이상이면 좋겠어요. 픽업은 퇴근 후라 7시 넘어서도 될까요?', allergy: '' });
  mk(9, 'requested', { o: { text: '결혼 1주년 축하해' }, request: '레터링은 금색 글씨로, 위에 생화 조금 올려 주실 수 있나요? 가능하면 추가금 알려 주세요.' });
  mk(13, 'requested', { o: { text: '졸업 축하해 지우야' }, request: '' });
  mk(16, 'requested', { o: { text: '사랑해 엄마' }, request: '엄마 생신이에요. 장식에 견과류 절대 안 들어가게 부탁드려요.', allergy: '견과류' });
  mk(21, 'requested', { o: { text: 'Merry Christmas' }, request: '크리스마스 느낌으로 초록·빨강 포인트 넣어 주세요. 산타 토퍼 있으면 같이 넣어 주세요!' });
  mk(6, 'change');
  mk(11, 'change', { patch: { time: '17:00', text: '생일 축하해 민지야' }, chgMsg: '그날 오후 3시는 꽉 차서 5시로 바꿨어요. 문구는 이름을 넣어서 고쳤어요.', redo: '5시는 너무 늦어요. 4시까지는 안 될까요?' });
  mk(14, 'change', { patch: { size: sizes.includes('h2') ? 'h2' : sizes[0] }, chgMsg: '말씀하신 인원(8명)이면 2호가 맞아요. 2호로 바꿨어요.', cok: true });
  mk(18, 'change', { patch: { cream: 'lavender' }, chgMsg: '요청하신 보라색은 라벤더 크림으로 할게요.' });
  return out;
}
// 예시 주문을 넣을 때 가게 작품 사진이 하나도 없으면 예시 사진(대표 디자인·작품)도 같이 넣는다 — 지울 때 같이 지운다
export const addSampleOrders = () => setState((s) => {
  if (!s.shop) return s;
  const pf = s.shop.portfolio || [];
  const shop = pf.some((p) => !p.sample) ? s.shop : { ...s.shop, portfolio: [...pf.filter((p) => !p.sample), ...SAMPLE_PORTFOLIO] };
  return { ...s, shop, orders: [...s.orders.filter((o) => !o.sample), ...makeSampleOrders(shop)] };
});
export const removeSampleOrders = () => setState((s) => ({ ...s, orders: s.orders.filter((o) => !o.sample), shop: s.shop ? { ...s.shop, portfolio: (s.shop.portfolio || []).filter((p) => !p.sample) } : s.shop }));
