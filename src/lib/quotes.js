// 케이크 견적 받기 (숨고처럼): AI로 만든 케이크 사진 + 몇 가지 답 → 비슷한 작품이 많은 가게에 요청 → 가게마다 견적 → 손님이 하나 고르기
// · 입점 전 가게: 사장님이 직접 답하지 않으므로 '예상 견적' = 가게 공개 가격(없으면 수원 평균) + 고른 옵션 (lib/price.js 와 같은 계산)
// · 이 기기에 등록한 내 가게(사장님 모드): 사장님이 금액을 적어 보내면 '사장님 견적'
// · 가게 순서(비슷한 정도): 가게 작품 사진과 색·크림·디자인이 얼마나 닮았는지(tools/shop-looks.mjs 로 미리 계산) + 가게 스타일 · 태그 · 거리
// 화면: screens/customer/Quote.jsx (손님) · screens/owner/OwnerQuote.jsx (사장님) · 도착 시계: lib/quoteTick.js
import { getState, setState } from './state.js';
import { getStores, distKm, fmtKm, canOrderInApp, dayStatus, shopToStore } from './stores.js';
import { cakePhotos } from './shopPhotos.js';
import { estimate } from './price.js';
import { createOrder } from './orders.js';
import { notify } from './notify.js';
import { fromSeed } from './claim.js';
import { loadDataURL, toDataURL, analyzeImage } from './image.js';
import { hash, uid, won, hexToRgb } from './util.js';
import { CREAMS } from '../data/catalog.js';
import LOOKS from '../data/shopLooks.json';
import { makeCatOf } from '../data/makeCats.js';
import { PICKS } from '../data/picks.js';
import { nav } from './router.js';
import './kakao.js'; // 팀 목록 가게 100곳의 위치(미리 넣어 둔 카카오 장소)를 먼저 깔아 둔다 — 지도 홈을 안 거치고 들어와도 같은 가게가 보이게

// 가게 스타일 → 가게 태그에서 찾을 말 (data/picks.js tags: 레터링 · 플라워 · 떡케이크 · 도시락 · 입체 · 피규어 · 캐릭터 · 생화 · 2단케이크 · 포토 …)
const STYLE_KW = { lettering: ['레터링', '문구'], character: ['캐릭터', '그림', '피규어'], flower: ['플라워', '앙금', '생화'], photo: ['포토'], rice: ['떡', '쌀'], '3d': ['입체', '피규어'], tiered: ['2단'] };
const STYLE_NAME = { lettering: '레터링', character: '그림·캐릭터', flower: '플라워', photo: '포토', rice: '떡케이크', '3d': '입체', tiered: '2단' };
const PICK_TAGS = new Map(PICKS.filter((p) => p.no != null).map((p) => [p.no, p.tags || '']));

export const AREAS = [[2, '2km 안'], [5, '5km 안'], [10, '10km 안'], [40, '수원 전체']];
export const BUDGETS_Q = [[null, '상관없어요'], [[30000, 39999], '3만원대'], [[40000, 49999], '4만원대'], [[50000, 59999], '5만원대'], [[60000, 200000], '6만원 이상']];
export const TIMES_Q = ['11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'];
export const MEMO_CHIPS = ['사진이랑 최대한 비슷하게', '색은 조금 더 연하게', '초 같이 주세요', '보냉백에 담아 주세요', '알레르기가 있어요'];
const SEND_TO = 7; // 한 번에 요청을 보내는 가게 수 (숨고처럼 몇 곳만)
const TOP_SIM = 4; // 그중 가장 닮은 가게 수 · 나머지는 가격을 공개한 가게 중 닮은 순 (예상 견적이 가게마다 달라지게)

// ── 사진끼리 비교: 주요 색(Lab 거리) · 크림 색 · 디자인 추측 · 화려함 ──
const toLab = ([r, g, b]) => {
  const f = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const g3 = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = g3(x); y = g3(y); z = g3(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const labOf = (hex) => toLab(hexToRgb(hex[0] === '#' ? hex : `#${hex}`));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const CREAM_LAB = Object.fromEntries(CREAMS.map((c) => [c.id, labOf(c.hex)]));
const creamName = (id) => CREAMS.find((c) => c.id === id)?.name || '';
// AI 사진 분석 결과(lib/image.js analyzeImage) → 비교용
export const lookOf = (a) => (a ? { cream: a.cream, col: a.colorful, design: a.design, pal: (a.palette || []).slice(0, 3).map((p) => ({ lab: labOf(p.hex), w: p.pct })) } : null);
// 가게 사진 정보 ([번호, 크림, 화려함, 디자인, 'hex:비율,…']) → 비교용 (가게마다 한 번만)
const shopLookCache = new Map();
function shopLooks(no) {
  if (no == null) return [];
  if (!shopLookCache.has(no)) shopLookCache.set(no, (LOOKS.shops[String(no)] || []).map(([n, cream, col, design, pal]) => ({ n, cream, col, design, pal: pal.split(',').filter(Boolean).map((x) => { const [h, w] = x.split(':'); return { lab: labOf(h), w: +w }; }) })));
  return shopLookCache.get(no);
}
function lookSim(A, B) {
  let s = 0, W = 0;
  for (const a of A.pal) { let best = 1e9; for (const b of B.pal) best = Math.min(best, dist(a.lab, b.lab)); s += a.w * Math.exp(-best / 22); W += a.w; }
  const pal = W ? s / W : 0;
  const cream = A.cream === B.cream ? 1 : Math.exp(-dist(CREAM_LAB[A.cream] || [0, 0, 0], CREAM_LAB[B.cream] || [100, 0, 0]) / 30);
  const col = 1 - Math.min(1, Math.abs(A.col - B.col) / 0.6);
  return 0.45 * pal + 0.3 * cream + 0.1 * (A.design === B.design ? 1 : 0) + 0.15 * col;
}

// AI로 만든 케이크에서 가게를 고를 때 쓸 특징
export function cakeWant(draft) {
  const cat = makeCatOf(draft?.cat);
  const o = draft?.opts || {};
  const styles = [...new Set((cat?.styles || o.styles || ['lettering']).filter((x) => STYLE_KW[x]))];
  const kw = new Set(styles.flatMap((x) => STYLE_KW[x]));
  if (draft?.text?.trim()) kw.add('레터링');
  if (o.size === 'mini') { kw.add('미니'); kw.add('도시락'); }
  if (o.toppings?.includes('freshflower')) kw.add('생화');
  if (o.toppings?.includes('macaron')) kw.add('마카롱');
  return { styles, kw: [...kw], catName: cat?.name || '케이크' };
}

// 가게 한 곳의 비슷한 정도 (0~99)와 그 이유 · look: AI 사진 분석(없으면 사진 비교는 빼고)
function simOf(s, want, area, look = null) {
  const d = s.lat != null ? distKm(area, s) : 0;
  const sty = s.styles || [];
  const tagText = `${s.tags || PICK_TAGS.get(s.no) || ''} ${s.note || ''}`;
  const styleHit = want.styles.filter((x) => sty.includes(x));
  const styleFit = want.styles.length ? styleHit.length / want.styles.length : 0;
  const kwHit = want.kw.filter((k) => tagText.includes(k) || sty.some((x) => (STYLE_KW[x] || []).includes(k)));
  const tagFit = want.kw.length ? kwHit.length / want.kw.length : 0;
  let photos = cakePhotos(s);
  const n = photos.length || (s.portfolio || []).length;
  // 작품 사진과 내 케이크 비교: 가장 닮은 두 장의 평균 · 사진은 닮은 순으로
  let photoSim = 0.4, best = null;
  if (look) {
    const sims = shopLooks(s.no).map((x) => ({ n: x.n, cream: x.cream, v: lookSim(look, x) })).sort((a, b) => b.v - a.v);
    if (sims.length) {
      photoSim = (sims[0].v + (sims[1]?.v ?? sims[0].v)) / 2;
      best = sims[0];
      const rank = new Map(sims.map((x, i) => [x.n, i]));
      photos = [...photos].sort((a, b) => (rank.get(a.n) ?? 99) - (rank.get(b.n) ?? 99));
    }
  }
  // '비슷해요 %' = 작품 사진(색·크림·디자인)과 가게 스타일·태그 (사진이 없으면 스타일·태그만)
  const sim = look ? 0.38 * styleFit + 0.14 * tagFit + 0.48 * photoSim : 0.7 * styleFit + 0.3 * tagFit;
  const why = [];
  // 크림 이름은 배경색으로 잘못 잡히기 쉬운 흰색·코코아·네이비는 말하지 않는다
  if (best && best.v >= 0.62) why.push(best.cream === look.cream && !['white', 'cocoa', 'navy'].includes(look.cream) ? `${creamName(look.cream)} 크림 케이크 사진이 있어요` : '색이 비슷한 케이크 사진이 있어요');
  if (styleHit.length) why.push(`${styleHit.map((x) => STYLE_NAME[x]).join('·')} 케이크를 만들어요`);
  const extra = kwHit.filter((k) => !styleHit.some((x) => STYLE_KW[x].includes(k)));
  if (extra.length) why.push(`${[...new Set(extra)].slice(0, 2).join('·')} 작품이 있어요`);
  if (n) why.push(`케이크 사진 ${n}장`);
  if (s.lat != null) why.push(fmtKm(d));
  const main = cakePhotos(s)[0]?.thumb || null;
  return { d, sim: Math.max(1, Math.min(99, Math.round(100 * sim))), fit: styleFit + tagFit, why, main, photos: photos.slice(0, 8).map((p) => p.thumb) };
}

// 요청 받을 곳(내 위치 + 반경) 안에서 비슷한 가게 순서
export function matchShops(st, want, area, look = null) {
  const rows = [];
  for (const s of getStores(st)) {
    if (s.hidden || s.unplaced || s.lat == null) continue;
    const r = simOf(s, want, area, look);
    if (r.d > area.km) continue;
    rows.push({ s, ...r });
  }
  let good = rows.filter((r) => r.fit > 0);
  if (good.length < 3) good = rows.filter((r) => r.photos.length); // 맞는 가게가 너무 적으면 사진이 있는 가까운 가게도
  return good.sort((a, b) => b.sim - a.sim || a.d - b.d);
}

// 손님이 고른 답 → 주문서와 같은 모양의 옵션 (주문할 때 그대로 쓴다)
function orderOpts(draft, a, thumb) {
  const cat = makeCatOf(draft.cat);
  const ao = draft.opts || {};
  return {
    shape: ao.shape || 'round', size: a.size, design: cat?.design || 'simple', cream: ao.cream || 'white', flavor: a.flavor,
    text: draft.text || '', noText: !draft.text, font: ['jua', 'pen', 'gaegu', 'gowun'].includes(ao.font) ? ao.font : 'jua', textColor: ao.textColor || 'berry',
    toppings: ao.toppings || [], extras: [ao.candle && 'candle', ao.plateText?.trim() && 'plate'].filter(Boolean), plateText: (ao.plateText || '').trim(),
    date: a.date, time: a.time, request: [draft.request, a.memo].map((x) => (x || '').trim()).filter(Boolean).join(' / '), allergy: '',
    refPhoto: thumb, variant: 0, pickId: null, pickName: 'AI로 만든 케이크',
  };
}

// 가게 한 곳의 견적 (예상): 가격표가 있으면 그 금액, 범위면 가운데를 천 원 단위로
function priceOf(store, o) {
  const e = estimate(store, o);
  const price = e.exact ? e.lo : Math.round((e.lo + e.hi) / 2000) * 1000;
  return { price, lo: e.lo, hi: e.hi, basis: e.basis, lines: e.lines.map(({ label, lo, hi, warn }) => ({ label, lo, hi, warn: !!warn })) };
}

// 요청서 만들기 → 가게마다 도착 시각을 정해 두고 저장 (lib/quoteTick.js 가 시각이 되면 '도착'으로 바꾼다)
export async function newQuoteReq(draft, a) {
  const st = getState();
  let thumb = draft.src, look = null;
  try { const img = await loadDataURL(draft.src); thumb = toDataURL(img, 560, 0.82); look = lookOf(analyzeImage(img)); } catch { /* 원본 그대로 · 사진 비교 없이 */ }
  const want = cakeWant(draft);
  const area = { lat: st.loc.lat, lng: st.loc.lng, label: st.loc.label, km: a.km };
  const o = orderOpts(draft, a, thumb);
  // 받을 가게: 가장 닮은 4곳 + 가격을 공개한 가게 중 닮은 순 (가격을 모르는 가게만 고르면 견적이 다 '평균가'가 된다)
  const all = matchShops(st, want, area, look);
  const rows = all.slice(0, TOP_SIM);
  const priced = (s) => canOrderInApp(s) || !!s.price?.[a.size]?.[0]; // 이 크기 가격을 공개한 가게
  for (const r of all) { if (rows.length >= SEND_TO) break; if (!rows.includes(r) && priced(r.s)) rows.push(r); }
  for (const r of all) { if (rows.length >= SEND_TO) break; if (!rows.includes(r)) rows.push(r); }
  const id = uid('qr');
  const t0 = Date.now();
  // 이 기기에 등록한 내 가게(사장님 모드)는 언제나 받는다 → 사장님이 직접 답하면 '사장님 견적'
  const mine = st.shop ? getStores(st).find((s) => s.id === st.shop.id) : null;
  const list = mine && !rows.some((r) => r.s.id === mine.id) ? [{ s: mine, ...simOf(mine, want, area, look) }, ...rows.slice(0, SEND_TO - 1)] : rows;
  let k = 0;
  const shops = list.map((r) => {
    const own = !!mine && r.s.id === mine.id;
    const p = priceOf(r.s, o);
    const day = dayStatus(r.s, a.date, st.orders);
    const decline = !own && !day.ok && ['closed', 'lead', 'full', 'paused', 'past'].includes(day.code) ? day.reason : null;
    // 보내는 모션(약 3.6초)이 끝난 뒤부터 하나씩 도착 — 받은 견적 화면에서 도착하는 모습이 보이게
    const at = own ? null : t0 + 4200 + k++ * 1150 + (hash(r.s.id + id) % 500);
    return {
      id: r.s.id, name: r.s.name, gu: r.s.gu || '', no: r.s.no ?? null, d: r.d, sim: r.sim, why: r.why, photos: r.photos, main: r.main,
      kind: own ? 'owner' : 'est', state: 'wait', arriveAt: at, decline, ...p, partner: canOrderInApp(r.s),
    };
  });
  const req = { id, at: new Date(t0).toISOString(), src: thumb, cat: draft.cat, catName: want.catName, text: draft.text || '', area, budget: a.budget, budgetName: BUDGETS_Q.find((b) => b[0] === a.budget)?.[1] || '상관없어요', memo: a.memo || '', o, shops, status: 'open' };
  setState((s) => ({ ...s, quoteReqs: [req, ...(s.quoteReqs || [])].slice(0, 6) }));
  return req;
}

export const quoteById = (st, id) => (st.quoteReqs || []).find((r) => r.id === id) || null;
export const reqTitle = (r) => (r.text ? `“${r.text}” ${r.catName}` : `${r.catName} 케이크`);

// 손님: 견적 하나를 골라 주문 → 기존 주문 흐름(입점 가게는 사장님께 전송 · 입점 전 가게는 완성된 주문서를 가게에 보내기)
export function chooseQuote(reqId, shopId, customer) {
  const st = getState();
  const r = quoteById(st, reqId);
  const q = r?.shops.find((x) => x.id === shopId);
  const store = q && getStores(st).find((s) => s.id === q.id);
  if (!store) throw new Error('가게 정보를 찾지 못했어요');
  const note = q.kind === 'owner' ? `[견적] 사장님 견적 ${won(q.price)}으로 주문해요` : `[견적] 예상 견적 ${won(q.price)} 보고 주문해요`;
  const o = { ...r.o, request: [r.o.request, note].filter(Boolean).join(' / ') };
  setState({ me: customer });
  let order = createOrder(store, o, customer);
  // 사장님이 직접 보낸 견적이면 그 금액을 주문의 예상 금액으로 (사장님이 확정할 때도 이 금액이 기본값)
  if (q.kind === 'owner') {
    const est = { lo: q.price, hi: q.price, exact: true, basis: 'menu', lines: [{ label: '사장님 견적', lo: q.price, hi: q.price }] };
    order = { ...order, est, quote: { reqId, price: q.price } };
    setState((s) => ({ ...s, orders: s.orders.map((x) => (x.id === order.id ? { ...x, est, quote: order.quote } : x)) }));
  }
  setState((s) => ({ ...s, quoteReqs: s.quoteReqs.map((x) => (x.id === reqId ? { ...x, status: 'chosen', chosen: shopId, orderId: order.id } : x)) }));
  return order;
}

// 사장님 화면: 이 기기 가게로 온 견적 요청
export const ownerReqs = (st) => (st.shop ? (st.quoteReqs || []).filter((r) => r.shops.some((q) => q.id === st.shop.id)) : []);
export const ownerQuoteOf = (st, r) => r.shops.find((q) => q.id === st.shop?.id) || null;
export function ownerEstimate(st, r) {
  const store = shopToStore(st.shop, 'partner');
  return estimate(store, r.o);
}
export function sendOwnerQuote(reqId, { price, msg, pickup }) {
  const st = getState();
  const sid = st.shop?.id;
  if (!sid) return;
  setState((s) => ({ ...s, quoteReqs: s.quoteReqs.map((r) => (r.id !== reqId ? r : { ...r, shops: r.shops.map((q) => (q.id !== sid ? q : { ...q, kind: 'owner', state: 'arrived', price, msg, pickup, lo: price, hi: price, basis: 'menu', lines: [{ label: '사장님이 보낸 금액', lo: price, hi: price }], decline: null, sentAt: new Date().toISOString() })) })) }));
  notify('c', 'status', `사장님 견적이 도착했어요 · ${st.shop.name}`, `${won(price)}${msg ? ' · ' + msg.slice(0, 30) : ''}`, `/c/quote/${reqId}`);
}

// 12/07: 사장님이 견적 요청을 거절 (손님 '받은 견적'에 거절 이유와 함께 뜬다)
export function declineOwnerQuote(reqId, reason) {
  const st = getState();
  const sid = st.shop?.id;
  if (!sid) return;
  setState((s) => ({ ...s, quoteReqs: s.quoteReqs.map((r) => (r.id !== reqId ? r : { ...r, shops: r.shops.map((q) => (q.id !== sid ? q : { ...q, kind: 'owner', state: 'declined', decline: reason || '이번에는 만들기 어려워요', sentAt: new Date().toISOString() })) })) }));
  notify('c', 'status', `${st.shop.name} 사장님이 견적을 거절했어요`, reason || '', `/c/quote/${reqId}`);
}

// 체험: 입점 전 가게 사장님이 되어 이 견적 요청에 직접 답해 보기 (주문 체험과 같은 방식 · 이 기기에서만)
export function tryOwnerQuote(reqId, shopId) {
  const st = getState();
  const store = getStores(st).find((s) => s.id === shopId);
  if (!store) return;
  if (st.shop && st.shop.id !== shopId && !confirm(`지금 등록된 가게(${st.shop.name}) 대신 ‘${store.name}’ 사장님으로 체험할까요?`)) return;
  const shop = st.shop?.id === shopId ? st.shop : fromSeed(store);
  setState((s) => ({
    ...s, role: 'owner', shop, shopKeys: st.shop?.id === shopId ? s.shopKeys : null,
    quoteReqs: s.quoteReqs.map((r) => (r.id !== reqId ? r : { ...r, shops: r.shops.map((q) => (q.id !== shopId ? q : { ...q, kind: 'owner', state: 'wait', decline: null })) })),
  }));
  nav(`/o/quote/${reqId}`, { replace: true });
}
