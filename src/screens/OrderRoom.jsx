// 주문 대화방 — 손님과 사장님이 같은 화면 구조로 본다.
// 위: 주문 요약(시안·금액·진행 단계) / 가운데: 지금 해야 할 일 버튼 + 대화 / 아래: 메시지 입력
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { CakeView, Header, Empty, StatusTag, Stars, toast, PhotoPick, PriceInput, Sheet, Seg, Portal } from '../components/ui.jsx';
import { useApp, patchShop } from '../lib/state.js';
import { nav, queryOf } from '../lib/router.js';
import { getStores, shopToStore, mapLinks, canOrderInApp, isPeak } from '../lib/stores.js';
import { estimate, ruleCheck, verdictOf } from '../lib/price.js';
import { act, evText, markSeen, changeList, isSystemish, STEPS, stepOf, LIVE, PAY_NAME } from '../lib/orders.js';
import { flavorsOf, addonsOf, sizesOf, textPosOf } from '../lib/shopMenu.js';
import TextPos from '../components/TextPos.jsx';
import { readLink } from '../lib/notify.js';
import { liveStatus, onLiveStatus } from '../lib/live.js';
import { orderView, orderText, decoList, flavorName, pickupNotice } from '../lib/ordertext.js';
import { orderLink, giftLink } from '../lib/share.js';
import { loadImage, toDataURL } from '../lib/image.js';
import { won, man, range, fmtDate, relDay, ago, maskName, maskPhone, shareText, copyText } from '../lib/util.js';
import { SHAPES, SIZES, sizeOf, designOf, creamOf, fontOf, textColorOf, optName } from '../data/catalog.js';
import OrderThumb from '../components/OrderThumb.jsx';
import OrderPaper from '../components/OrderPaper.jsx';
import { aiChangeOrder, ruleChangeOrder } from '../lib/ai.js';

// 진행 막대 5단계 (요청 → 확정 → 결제 → 제작 → 픽업) · 단계를 누르면 그 단계 설명과 있었던 일이 열린다
export function Steps({ order, onPick, sel }) {
  const status = order.status;
  const step = stepOf(order);
  const dead = ['declined', 'canceled'].includes(status);
  const fin = status === 'done';
  return (
    <div className={`steps ${onPick ? 'pickable' : ''}`}>
      {STEPS.map((s, i) => {
        const cls = `st ${dead ? '' : fin || i < step ? 'done' : i === step ? 'now' : ''} ${sel === i ? 'sel' : ''}`;
        const inner = <><i>{fin || i < step ? <Icon n="check" /> : i + 1}</i><span>{s}</span></>;
        return onPick ? <button key={s} className={cls} onClick={(e) => { e.stopPropagation(); onPick(sel === i ? null : i); }}>{inner}</button> : <div key={s} className={cls}>{inner}</div>;
      })}
    </div>
  );
}
const STEP_HELP = [
  '주문서를 가게에 보냈어요. 사장님이 보고 확정하거나, 고친 주문서(수정 제안)를 보내요.',
  '주문서가 맞춰지면 확정돼요. 확정되면 손님이 결제 방법을 골라요.',
  '현금 이체나 픽업 때 카드 중에 골라요. 사장님이 입금을 확인하면 제작이 시작돼요.',
  '케이크를 만들고 있어요. 시안이 오면 확인해 주세요.',
  '케이크가 다 되면 알려 드려요. 정한 시간에 받으러 가요.',
];
// 단계별로 있었던 일
const STEP_OF = (ev) => (['request', 'revise'].includes(ev.t) ? 0 : ['approve', 'auto', 'change', 'cok', 'cfix', 'decline', 'accept', 'cancel'].includes(ev.t) ? 1 : ['paymethod', 'payok', 'paid'].includes(ev.t) ? 2 : ['proof', 'proofok', 'prooffix'].includes(ev.t) || (ev.t === 'advance' && ev.to === 'making') ? 3 : ev.t === 'advance' || ev.t === 'review' ? 4 : -1);
function StepDetail({ order, i, onClose }) {
  const evs = (order.ev || []).filter((e) => STEP_OF(e) === i);
  const proofImgs = i === 3 ? (order.ev || []).filter((e) => e.t === 'proof' && e.img && order.imgs?.[e.img]).map((e) => order.imgs[e.img]) : [];
  return (
    <div className="card pad stepdetail fadeup">
      <div className="row"><b className="grow">{i + 1}단계 · {STEPS[i]}</b><button className="btn xs ghost" onClick={onClose}>닫기</button></div>
      <div className="small" style={{ marginTop: 6, color: 'var(--ink2)' }}>{STEP_HELP[i]}</div>
      {i === 0 && <div style={{ marginTop: 10 }}><OrderPaper order={order} compact /></div>}
      {proofImgs.length > 0 && <div className="row" style={{ marginTop: 10, gap: 6 }}>{proofImgs.map((src, k) => <img loading="lazy" decoding="async" key={k} src={src} alt="시안" style={{ width: 84, height: 84, borderRadius: 12, objectFit: 'cover' }} />)}</div>}
      {evs.length > 0 && <div className="stepevs">{evs.map((e) => <div key={e.id} className="sev"><span>{evText(e, order).split('\n')[0]}</span><small>{new Date(e.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></div>)}</div>}
      {i === 2 && order.finalPrice != null && <div className="small muted" style={{ marginTop: 8 }}>확정 금액 {won(order.finalPrice)}{order.payMethod ? ` · ${PAY_NAME[order.payMethod]}` : ''}{order.paid ? ' · 입금 확인' : ''}</div>}
    </div>
  );
}

function useLive() { const [v, set] = useState(liveStatus()); useEffect(() => onLiveStatus(() => set(liveStatus())), []); return v; }

function Summary({ order, role, open, setOpen, stepSel, onStep }) {
  const x = order.o;
  const deco = decoList(x);
  const [tab, setTab] = useState('pv');
  const ref = order.imgs?.ref;
  return (
    <div className="card room-sum">
      <button className="rs-top" onClick={() => setOpen(!open)}>
        <div className="rs-th"><OrderThumb order={order} /></div>
        <div className="grow">
          <div className="b">{role === 'o' ? `${maskName(order.customer?.name)} · ${sizeOf(x.size).name} ${x.pickName || designOf(x.design).name}` : `${sizeOf(x.size).name} ${x.pickName || designOf(x.design).name}`}</div>
          <div className="small muted">{relDay(x.date)} · {fmtDate(x.date)} {x.time} 픽업</div>
          <div className="small"><b className="pink">{order.finalPrice != null ? won(order.finalPrice) : range(order.est?.lo, order.est?.hi)}</b> <span className="muted">{order.finalPrice != null ? '확정' : '예상'}</span>{order.paid && <span className="tag ok" style={{ marginLeft: 6 }}>입금 완료</span>}</div>
        </div>
        <Icon n={open ? 'down' : 'right'} size="sm" />
      </button>
      <Steps order={order} onPick={onStep} sel={stepSel} />
      {open && (
        <div className="rs-body fadeup">
          {ref && <div style={{ marginBottom: 8 }}><Seg value={tab} onChange={setTab} items={[['pv', '앱 시안'], ['ref', role === 'o' ? '손님 참고 사진' : '내 참고 사진']]} /></div>}
          <div style={{ height: 190, borderRadius: 14, overflow: 'hidden', background: 'var(--p50)' }}>{tab === 'ref' && ref ? <img loading="lazy" decoding="async" src={ref} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <CakeView o={orderView(order)} fancy />}</div>
          <div style={{ marginTop: 10 }}>
            {role === 'o' && <div className="kv"><span>주문자</span><b>{maskName(order.customer?.name)} · {maskPhone(order.customer?.phone)}</b></div>}
            {role === 'c' && <div className="kv"><span>가게</span><b>{order.storeName}</b></div>}
            <div className="kv"><span>모양·크기</span><b>{optName(SHAPES, x.shape)} · {sizeOf(x.size).name} ({sizeOf(x.size).cm}cm)</b></div>
            <div className="kv"><span>디자인</span><b>{x.pickName ? `${x.pickName} (가게 대표 디자인)` : ref ? '손님이 올린 사진으로' : designOf(x.design).name}{x.variant ? ` · 시안 ${x.variant + 1}` : ''}</b></div>
            <div className="kv"><span>맛·크림</span><b>{flavorName(x)} · {creamOf(x.cream).name}</b></div>
            <div className="kv"><span>문구</span><b>{x.noText ? '없음' : `“${x.text}”`}</b></div>
            {!x.noText && <div className="spell" style={{ marginTop: 4 }}>한 글자씩: <b>{[...x.text].map((c) => (c === ' ' ? '␣' : c)).join(' ')}</b><div className="xs muted">{fontOf(x.font).name}체 · {textColorOf(x.textColor).name} 글씨</div></div>}
            {deco.length > 0 && <div className="kv"><span>장식·추가</span><b>{deco.join(', ')}</b></div>}
            {x.plateText && <div className="kv"><span>판 문구</span><b>{x.plateText}</b></div>}
            {x.request && <div className="kv"><span>요청</span><b>{x.request}</b></div>}
            {x.allergy && <div className="kv"><span>알레르기</span><b style={{ color: 'var(--danger)' }}>{x.allergy}</b></div>}
            {order.gift && <div className="kv"><span>선물</span><b>받는 분 {order.gift.to}님이 픽업</b></div>}
            <div className="kv"><span>주문번호</span><b>{order.id}</b></div>
          </div>
        </div>
      )}
    </div>
  );
}

// 12/07: 최종 확정 내용 — 대화가 길어져도 위에 붙어 있는 한 줄 카드 (픽업 · 디자인 · 문구 · 금액)
export function FinalPin({ order }) {
  const x = order.o;
  if (['declined', 'canceled', 'external'].includes(order.status)) return null;
  const fixed = order.finalPrice != null && !['requested'].includes(order.status);
  const pending = order.status === 'change';
  return (
    <div className={`finalpin ${fixed ? 'ok' : ''}`}>
      <div className="fp-h">
        <b>{fixed ? '최종 확정 내용' : '확정 전 주문 내용'}</b>
        {order.changeRound > 0 && <small>수정 {order.changeRound}번 주고받음</small>}
        {pending && <span className="fp-pend">{order.custOk ? '최종 승인 기다리는 중' : '수정안 확인 중'}</span>}
      </div>
      <div className="fp-g">
        <div className="fp-th"><OrderThumb order={order} /></div>
        <div><span>픽업</span><b>{x.date ? `${fmtDate(x.date)} ${x.time || ''}` : '미정'}</b></div>
        <div><span>디자인</span><b>{sizeOf(x.size).name} · {x.pickName || designOf(x.design).name}</b></div>
        <div><span>문구</span><b>{x.noText || !x.text ? '없음' : `“${x.text}”`}</b></div>
        <div><span>금액</span><b className="pink">{order.finalPrice != null ? won(order.finalPrice) : range(order.est?.lo, order.est?.hi)}</b></div>
      </div>
    </div>
  );
}

function Thread({ order, role, onCounter }) {
  // 장부 고치기(ledit)는 사장님만 보는 기록 — 손님 대화에는 안 보인다
  const evs = (order.ev || []).filter((e) => e.t !== 'img' && (e.t !== 'ledit' || role === 'o'));
  return (
    <div className="thread">
      {evs.map((ev, i) => {
        const mine = ev.by === role, sys = ev.by === 's' || ev.t === 'ledit';
        const text = evText(ev, order);
        const img = ev.img ? order.imgs?.[ev.img] : null;
        const k = ev.id || `ev${i}-${ev.t}`; // 아주 예전 기록은 id가 없을 수 있다
        if (sys || (isSystemish(ev) && ev.t !== 'request' && !ev.msg && ['advance', 'paid'].includes(ev.t))) {
          return <div key={k} className="tsys"><span>{text}</span><small>{ago(ev.at)}</small></div>;
        }
        if (ev.t === 'change' || (ev.t === 'revise' && ev.changes?.length)) return <ChangeCard key={k} ev={ev} order={order} role={role} mine={mine} onCounter={onCounter} />;
        return (
          <div key={k} className={`bub ${mine ? 'me' : ''} ${ev.t !== 'msg' ? 'act' : ''}`}>
            {!mine && <small className="who">{ev.by === 'o' ? `${order.storeName} 사장님` : maskName(order.customer?.name) + '님'}</small>}
            {ev.t === 'proof' && <div className="proofimg">{img ? <img loading="lazy" decoding="async" src={img} alt="시안" /> : ev.img ? <div className="imgwait">사진 받는 중…</div> : <CakeView o={orderView(order)} fancy />}<span className="tag dark">제작 전 시안</span></div>}
            {ev.t === 'msg' && ev.img && (img ? <img loading="lazy" decoding="async" className="chatimg" src={img} alt="" /> : <div className="imgwait">사진 받는 중…</div>)}
            {text && <div className="tx">{text}</div>}
            <BubActs ev={ev} order={order} role={role} evs={evs} />
            <small className="tm">{ago(ev.at)}</small>
          </div>
        );
      })}
    </div>
  );
}

// 12/11 대화 안에서 바로 다음 단계로: 말풍선 아래 버튼 (가장 최근 말풍선에만, 지금 그 사람 차례일 때만)
//  확정(사장님) → 결제 안내 카드: 입금 계좌 + [현금 이체 · 입금했어요] / [픽업 때 카드로] (손님)
//  손님 결제 선택 → [입금 확인 · 제작 시작] (사장님) · 시안(사장님) → [이대로 만들어 주세요] / [수정 요청] (손님)
const CONFIRM_T = (e) => e.t === 'approve' || (e.t === 'accept' && e.by === 'o') || (e.t === 'accept' && e.final);
function BubActs({ ev, order, role, evs }) {
  const last = (f) => [...evs].reverse().find(f)?.id === ev.id;
  const s = order.status;
  if (CONFIRM_T(ev) && last(CONFIRM_T) && ['confirmed', 'paying', 'paid', 'making', 'proof', 'ready', 'done'].includes(s)) {
    const price = order.finalPrice;
    const pick = (method) => { act(order.id, 'c', 'paymethod', method === 'card' ? { method } : { method, sent: true }); toast(method === 'card' ? '픽업 때 카드로 결제한다고 알렸어요' : '입금했다고 알렸어요. 사장님이 확인하면 제작을 시작해요', 2800); };
    return (
      <div className="payask">
        <div className="pa-h">결제 안내{price != null && <b>{won(price)}</b>}</div>
        <div className="pa-acct"><span>{EX_BANK.bank} <b>{EX_BANK.no}</b></span><small>예금주 {order.storeName} · 예시 계좌</small></div>
        <div className="pa-say">위 계좌로 입금 부탁드려요. 카드는 픽업 때 결제할 수 있어요.</div>
        {s === 'confirmed' && role === 'c' && (
          <div className="pa-btns">
            <button className="btn pri sm" onClick={() => pick('transfer')}>현금 이체 · 입금했어요</button>
            <button className="btn line sm" onClick={() => pick('card')}>픽업 때 카드로</button>
          </div>
        )}
        {s === 'confirmed' && role === 'o' && <div className="pa-wait">손님이 결제 방법을 고르고 있어요</div>}
      </div>
    );
  }
  if (ev.t === 'paymethod' && role === 'o' && s === 'paying' && last((e) => e.t === 'paymethod')) {
    return <div className="pa-btns"><button className="btn ok sm" onClick={() => { act(order.id, 'o', 'payok'); toast(order.payMethod === 'card' ? '제작을 시작했어요' : '입금 확인 · 제작을 시작했어요'); }}>{order.payMethod === 'card' ? '확인 · 제작 시작' : '입금 확인 · 제작 시작'}</button></div>;
  }
  if (ev.t === 'proof' && role === 'c' && s === 'proof' && last((e) => e.t === 'proof')) {
    return (
      <div className="pa-btns">
        <button className="btn pri sm" onClick={() => { act(order.id, 'c', 'proofok'); toast('시안을 확정했어요'); }}>이대로 만들어 주세요</button>
        <button className="btn line sm" onClick={() => { const m = window.prompt('어디를 고치면 좋을까요?', ''); if (m == null) return; act(order.id, 'c', 'prooffix', { tags: [], msg: m.trim().slice(0, 200) }); toast('수정 요청을 보냈어요'); }}>수정 요청</button>
      </div>
    );
  }
  return null;
}

// 수정 카드: 사장님 '주문서를 고쳤어요' · 손님 '주문서 수정을 요청했어요' — 바뀐 점 + 금액 + '수정 n번째'
// 상대가 보낸 마지막 안이면 [이대로 확정] · [수정 요청(제안) 보내기]. [자세히 보기] → 바뀐 칸만 색으로 표시한 주문서 한 장
// 손님: 사장님이 고친 주문서가 아직 아니면 → 무엇을 다시 고칠지 적어 보낸다
export function askRedo(order) {
  const m = window.prompt('무엇을 다시 고쳐 드릴까요? (사장님께 그대로 전해져요)', '');
  if (m == null) return;
  act(order.id, 'c', 'cfix', { msg: m.trim().slice(0, 200) });
  toast('다시 고쳐 달라고 보냈어요. 사장님이 고치면 알려 드려요');
}
const afterPayOf = (order) => order.paid || ['paying', 'paid', 'proof', 'making', 'ready'].includes(order.status === 'change' ? order.changeFrom : order.status);
function ChangeCard({ ev, order, role, mine, onCounter }) {
  const [open, setOpen] = useState(false);
  const byOwner = ev.by !== 'c';
  const changes = ev.changes || [];
  const chEvs = (order.ev || []).filter((e) => e.t === 'change' || (e.t === 'revise' && e.changes?.length));
  const latest = chEvs[chEvs.length - 1]?.id === ev.id;
  const canAnswer = ev.t === 'change' && order.status === 'change' && latest && ev.by !== role;
  const round = ev.round || chEvs.findIndex((e) => e.id === ev.id) + 1;
  const price0 = order.finalPrice ?? order.est?.lo ?? null;
  const priceChanged = ev.price != null && ev.price !== price0;
  const proposed = { ...order, o: { ...order.o, ...(ev.patch || {}) }, finalPrice: ev.price ?? null, est: ev.est || order.est, ev: [] };
  const who = byOwner ? `${order.storeName} 사장님` : `${maskName(order.customer?.name)}님`;
  const accept = () => { act(order.id, role, 'accept'); setOpen(false); toast('이대로 확정했어요'); };
  const counter = () => { setOpen(false); setTimeout(() => onCounter?.(), 320); };
  const live = ev.t === 'change' && order.status === 'change' && latest;
  // 12/07 사장님이 고친 주문서: 손님 [다시 고쳐 주세요]·[확인했어요] → 사장님 [최종 승인]
  const acts = live && byOwner && role === 'c' ? (order.custOk
    ? <div className="cc-wait">확인했어요 · 사장님 최종 승인을 기다려요</div>
    : (
      <div className="cc-acts">
        <button className="btn line" onClick={() => { setOpen(false); askRedo(order); }}>다시 고쳐 주세요</button>
        <button className="btn pri" onClick={() => { act(order.id, 'c', 'cok'); setOpen(false); toast('확인했다고 알렸어요. 사장님이 최종 승인하면 확정돼요'); }}>확인했어요</button>
      </div>
    )) : live && byOwner && role === 'o' ? (order.custOk
    ? <div className="cc-acts"><button className="btn ok" onClick={() => { act(order.id, 'o', 'accept', { final: true }); setOpen(false); toast('최종 승인했어요 · 고친 주문서로 확정됐어요'); }}>손님 확인 완료 · 최종 승인{ev.price != null ? ` · ${won(ev.price)}` : ''}</button></div>
    : order.redo ? <div className="cc-acts"><button className="btn line" onClick={counter}>손님 말대로 다시 고치기</button></div> : null)
    : canAnswer && (
      <div className="cc-acts">
        <button className="btn line" onClick={counter}>{role === 'o' ? '수정 제안 보내기' : '수정 요청 보내기'}</button>
        <button className="btn pri" onClick={accept}>이대로 확정{ev.price != null ? ` · ${won(ev.price)}` : ''}</button>
      </div>
    );
  return (
    <div className={`bub chgcard ${mine ? 'me' : ''}`}>
      {!mine && <small className="who">{who}</small>}
      <div className="cc-h"><span className="ic"><Icon n="edit" size="sm" /></span>{byOwner ? '사장님이 주문서를 고쳤어요' : '손님이 주문서 수정을 요청했어요'}<span className="cc-round">수정 {round}번째</span></div>
      {!mine && latest && order.status === 'change' && <div className="xs" style={{ fontWeight: 700, margin: '2px 0 4px' }}>확인해 주세요</div>}
      {ev.msg && <div className="cc-msg">{ev.msg}</div>}
      {changes.length > 0 && (
        <div className="cc-list">
          {changes.slice(0, 3).map((c, i) => <div key={i}><span className="k">{c.k}</span><span className="v"><s>{c.from || '없음'}</s><i>→</i><b>{c.to}</b></span></div>)}
          {changes.length > 3 && <small>외 {changes.length - 3}가지</small>}
        </div>
      )}
      {ev.price != null && <div className="cc-price"><span>{priceChanged ? '바뀐 금액' : '금액'}</span><b>{won(ev.price)}</b></div>}
      {ev.price == null && ev.est && <div className="cc-price"><span>예상가</span><b>{range(ev.est.lo, ev.est.hi, true)}</b></div>}
      {priceChanged && afterPayOf(order) && <div className="paynote2">금액이 바뀌어요. 차액은 사장님과 따로 정해요</div>}
      {acts}
      <button className="cc-more" onClick={() => setOpen(true)}>바뀐 주문서 보기 <Icon n="right" size="sm" /></button>
      <small className="tm">{ago(ev.at)}</small>
      <Portal><Sheet open={open} onClose={() => setOpen(false)} title={`${byOwner ? '사장님이 고친 주문서' : '손님이 고친 주문서'} · 수정 ${round}번째`} footer={acts || null}>
        {ev.msg && <div className="cc-note">“{ev.msg}”</div>}
        <div className="xs muted" style={{ margin: '4px 0 8px' }}>노란색 칸이 바뀐 곳이에요.</div>
        <OrderPaper order={proposed} changes={changes} priceChanged={priceChanged} sumLabel={ev.price != null ? (byOwner ? '사장님이 정한 금액' : '금액') : '예상가'} />
        {priceChanged && afterPayOf(order) && <div className="paynote2">금액이 바뀌어요. 차액은 사장님과 따로 정해요</div>}
        {!canAnswer && order.status === 'change' && latest && ev.by === role && <div className="xs muted center" style={{ marginTop: 8 }}>상대가 확인하고 있어요.</div>}
        {!latest && <div className="xs muted center" style={{ marginTop: 8 }}>지난 안이에요. 맨 아래 최신 카드를 봐 주세요.</div>}
      </Sheet></Portal>
    </div>
  );
}

function Composer({ order, role, quick = [] }) {
  const [text, setText] = useState('');
  const live = useLive();
  const send = () => { const t = text.trim(); if (!t) return; act(order.id, role, 'msg', { text: t.slice(0, 500) }); setText(''); };
  const sendPhoto = async (file) => {
    try {
      const el = await loadImage(file);
      const key = 'chat' + Date.now().toString(36);
      act(order.id, role, 'img', { key, d: toDataURL(el, 340, 0.6) });
      act(order.id, role, 'msg', { text: text.trim().slice(0, 300), img: key });
      setText('');
    } catch { toast('사진을 읽지 못했어요'); }
  };
  return (
    <div className="composer">
      {quick.length > 0 && <div className="chips" style={{ padding: '0 0 6px' }}>{quick.map((q) => <button key={q} className="chip sm" onClick={() => setText(q)}>{q.length > 16 ? q.slice(0, 15) + '…' : q}</button>)}</div>}
      <div className="row">
        <PhotoPick onPick={sendPhoto} className="cbtn"><Icon n="image" /></PhotoPick>
        <input id="talk-inp" className="inp grow" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()} placeholder={role === 'o' ? '손님에게 메시지' : '사장님에게 메시지'} maxLength={500} />
        <button className="cbtn send" onClick={send} aria-label="보내기" disabled={!text.trim()}><Icon n="right" /></button>
      </div>
      {order.chan && live !== 'on' && <div className="xs muted" style={{ marginTop: 4 }}>{live === 'offline' ? '인터넷이 끊겼어요. 연결되면 자동으로 보내요.' : '상대 폰과 연결하는 중…'}</div>}
    </div>
  );
}

const FIX_TAGS = ['문구 수정', '글씨 크기·위치', '색상 변경', '그림 수정', '장식 추가·빼기'];
function ProofFixSheet({ open, onClose, order }) {
  const [tags, setTags] = useState([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (open) { setTags([]); setMsg(''); } }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title="시안 수정 요청" footer={<button className="btn pri block" disabled={!tags.length && !msg.trim()} onClick={() => { act(order.id, 'c', 'prooffix', { tags, msg: msg.trim() }); onClose(); toast('수정 요청을 보냈어요. 사장님이 다시 시안을 보내 줄 거예요'); }}>수정 요청 보내기</button>}>
      <div className="small muted">어디를 고치면 좋을지 골라 주세요. 사장님이 반영해서 시안을 다시 보내요.</div>
      <div className="chips wrap" style={{ marginTop: 10 }}>{FIX_TAGS.map((t) => <button key={t} className={`chip ${tags.includes(t) ? 'on' : ''}`} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>)}</div>
      <textarea className="inp" style={{ marginTop: 10 }} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} placeholder="자세히 적어 주세요 (예: ‘지민아’를 조금 더 크게)" />
    </Sheet>
  );
}

// ── 결제 화면 (실제 결제는 하지 않음) ──
// 확정되면 열린다. 맨 위 확정 금액 → 결제 방법(현금 이체 / 카드) → 현금 이체: 예시 계좌 + [입금했어요] · 카드: 등록은 준비 중, '픽업할 때 카드로'
// 계좌는 확정 전에는 어디에도 보이지 않는다.
export const EX_BANK = { bank: '에이크은행', no: '1234-5678-9012' };
const payOpen = (order) => order.finalPrice != null && (LIVE.includes(order.status) || (order.status === 'change' && LIVE.includes(order.changeFrom)));
export const needsPay = (order, store) => order.status === 'confirmed' && order.finalPrice != null && canOrderInApp(store);
export function PayScreen({ params }) {
  const st = useApp();
  const order = st.orders.find((x) => x.id === params.id);
  const [m, setM] = useState(order?.payMethod || 'transfer');
  const [later, setLater] = useState(true);
  if (!order) return <div className="screen"><Header title="결제하기" fallback="/c/orders" /><Empty>주문을 찾을 수 없어요.</Empty></div>;
  const x = order.o;
  if (!payOpen(order)) return <div className="screen"><Header title="결제하기" fallback={`/c/order/${order.id}`} /><Empty icon="receipt">아직 확정 전이에요.<br />사장님이 주문을 확정하면 결제할 수 있어요.</Empty></div>;
  const total = order.finalPrice;
  const chosen = order.status !== 'confirmed' && order.payMethod;
  const same = chosen && order.payMethod === m;
  const go = () => {
    if (m === 'card' && !later) { toast('픽업할 때 카드로 결제할게요를 골라 주세요'); return; }
    act(order.id, 'c', 'paymethod', { method: m, sent: m === 'transfer' });
    toast(m === 'transfer' ? '입금했다고 사장님께 알렸어요' : '픽업 때 카드로 결제한다고 알렸어요');
    nav(`/c/order/${order.id}`, { replace: true });
  };
  const copy = async () => { const ok = await copyText(`${EX_BANK.bank} ${EX_BANK.no} (예금주 ${order.storeName})`); toast(ok ? '계좌를 복사했어요' : '복사하지 못했어요'); };
  return (
    <div className="screen payscr">
      <Header title="결제하기" fallback={`/c/order/${order.id}`} />
      <div className="scroll pad paybody">
        <div className="paytop">
          <small>확정 금액</small>
          <b>{won(total)}</b>
          <span>{order.storeName} · {fmtDate(x.date)} {x.time} 픽업</span>
        </div>
        {chosen && <div className="note ok" style={{ marginTop: 10 }}>{order.payMethod === 'card' ? '픽업 때 카드로 결제한다고 알렸어요.' : '입금했다고 알렸어요.'} {order.status === 'paying' ? '사장님이 확인하면 제작을 시작해요.' : ''}</div>}
        <div className="flbl">결제 방법</div>
        <div className="g2">
          <button className={`payopt ${m === 'transfer' ? 'on' : ''}`} onClick={() => setM('transfer')}><b>현금 이체</b><span>계좌로 보내요</span></button>
          <button className={`payopt ${m === 'card' ? 'on' : ''}`} onClick={() => setM('card')}><b>카드</b><span>픽업 때 가게에서</span></button>
        </div>
        {m === 'transfer' && (<>
          <div className="acctbox">
            <div className="row">
              <span className="grow" style={{ minWidth: 0 }}><small>{EX_BANK.bank}</small><b>{EX_BANK.no}</b><span>예금주 {order.storeName}</span></span>
              <button className="btn xs line" onClick={copy}><Icon n="copy" size="sm" />복사</button>
            </div>
            <div className="acctex">예시 계좌예요. 실제로 입금하지 마세요.</div>
          </div>
          <p className="paysay">해당 계좌로 입금 부탁드립니다!</p>
        </>)}
        {m === 'card' && (<>
          <button className="cardreg" onClick={() => toast('카드 등록은 준비 중이에요')}><Icon n="plus" size="sm" />카드 등록하기</button>
          <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />픽업할 때 카드로 결제할게요</label>
        </>)}
        <div className="xs muted" style={{ marginTop: 12 }}>아직 실제 결제는 연결하지 않았어요. 돈이 나가지 않아요.</div>
      </div>
      <div className="paybar"><button className="btn pri block" disabled={!!same} onClick={go}>{same ? '사장님 확인을 기다려요' : m === 'transfer' ? '입금했어요' : '픽업 때 카드로 결제할게요'}</button></div>
    </div>
  );
}
// 대화방 안에서: 확정되면 '결제 방법을 골라 주세요' → 결제 화면
function PayPrompt({ order }) {
  return (
    <button className="payprompt" onClick={() => nav(`/c/pay/${order.id}`)}>
      <span className="ck">✓</span>
      <span className="grow"><b>주문이 확정됐어요</b><small>결제 방법을 골라 주세요</small></span>
      <span className="go">{won(order.finalPrice)} 결제 →</span>
    </button>
  );
}
// 손님: 수정 주고받는 중일 때 맨 위 할 일 카드 (preview = 사장님의 '손님 화면 연습' — 눌러도 보내지지 않는다)
export function CustChangeTodo({ order, preview = false }) {
  const myTurn = order.proposedBy !== 'c';
  const go = (f) => () => { if (preview) { toast('연습 화면이에요 · 손님이 누르면 이렇게 보내져요'); return; } f(); };
  if (!myTurn) return <div className="note" style={{ marginTop: 10 }}>사장님이 수정 요청을 확인하고 있어요.</div>;
  return (
    <div className="card pad todo">
      <div className="b">{order.custOk ? '확인했어요 · 사장님 최종 승인을 기다려요' : order.redo ? '다시 고쳐 달라고 보냈어요' : '사장님이 주문서를 고쳤어요. 확인해 주세요'}</div>
      <div className="small muted" style={{ margin: '4px 0 8px' }}>수정 {order.changeRound || 1}번째 · 바뀐 칸은 아래 수정 카드에서 노란색으로 보여요.</div>
      {order.proposedPrice != null && <div className="kv"><span>사장님이 정한 금액</span><b className="pink">{won(order.proposedPrice)}</b></div>}
      {!order.custOk && !order.redo && <div className="btns" style={{ marginTop: 10 }}><button className="btn line sm" onClick={go(() => askRedo(order))}>다시 고쳐 주세요</button><button className="btn pri sm" style={{ flex: 2 }} onClick={go(() => { act(order.id, 'c', 'cok'); toast('확인했다고 알렸어요. 사장님이 최종 승인하면 확정돼요'); })}>확인했어요</button></div>}
    </div>
  );
}
// ───────── 손님 화면 ─────────
const C_QUICK = ['당일 픽업 되나요?', '사진 보낼게요'];
export function CustomerOrder({ params, path }) {
  const st = useApp();
  const order = st.orders.find((x) => x.id === params.id);
  const [open, setOpen] = useState(false);
  const [chg, setChg] = useState(false);
  const [fix, setFix] = useState(false);
  const [stepSel, setStepSel] = useState(null);
  const [stars, setStars] = useState(5);
  const [rv, setRv] = useState('');
  const sc = useRef(null);
  const n = order?.ev?.length || 0;
  const s = order?.status;
  const store = order ? getStores(st).find((x) => x.id === order.storeId) : null;
  useEffect(() => { if (order) { markSeen(order.id, 'c'); readLink('c', `/c/order/${order.id}`); } sc.current?.scrollTo({ top: 1e6, behavior: 'smooth' }); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // 보고 있는 사이에 확정되면 결제 화면을 바로 연다
  const prev = useRef(s);
  useEffect(() => { if (order && prev.current && prev.current !== s && s === 'confirmed' && order.finalPrice != null && canOrderInApp(store)) nav(`/c/pay/${order.id}`); prev.current = s; }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  // 톡방으로 바로 (주문·대화 목록의 '사장님과 톡방' · 확정 카드)
  const goTalk = () => { sc.current?.scrollTo({ top: 1e6, behavior: 'smooth' }); setTimeout(() => document.getElementById('talk-inp')?.focus(), 350); };
  useEffect(() => { if (queryOf(path || '').get('chat')) { const t = setTimeout(goTalk, 450); return () => clearTimeout(t); } return undefined; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!order) return <div className="screen"><Header title="주문" fallback="/c/orders" /><Empty>주문을 찾을 수 없어요.</Empty></div>;
  const peak = isPeak(store, order.o.date);
  const canChange = ['requested', 'confirmed', 'paying', 'paid'].includes(s) && !peak;
  return (
    <div className="screen">
      <Header title={order.storeName} fallback="/c/orders" right={<span style={{ marginRight: 10 }}><StatusTag status={s} paid={order.paid} /></span>} />
      <div className="scroll pad room" ref={sc}>
        <Summary order={order} role="c" open={open} setOpen={setOpen} stepSel={stepSel} onStep={setStepSel} />
        <FinalPin order={order} />
        {stepSel != null && <StepDetail order={order} i={stepSel} onClose={() => setStepSel(null)} />}
        {s === 'external' && (
          <div className="card pad todo">
            <div className="b">가게에 주문서를 직접 보내 주세요</div>
            <div className="small muted" style={{ margin: '4px 0 10px' }}>아직 에이크 입점 전인 가게라, 완성된 주문서를 가게 카톡·인스타로 보내야 해요. 금액은 예상 견적이에요.</div>
            <div className="btns"><button className="btn pri sm" onClick={async () => { const ok = await copyText(orderText(order, await orderLink(order))); toast(ok ? '주문서를 복사했어요. 가게 채팅창에 붙여 넣으세요' : '복사하지 못했어요'); }}><Icon n="copy" size="sm" />주문서 복사</button>
              <button className="btn line sm" onClick={async () => { const r = await shareText({ title: '케이크 주문서', text: orderText(order), url: await orderLink(order) }); if (r === 'copied') toast('공유 대신 복사했어요'); }}><Icon n="share" size="sm" />카톡·문자</button></div>
            {store && <div className="linkrow">{store.insta && <a href={mapLinks(store).insta} target="_blank" rel="noreferrer"><Icon n="insta" />인스타</a>}<a href={mapLinks(store).kakao} target="_blank" rel="noreferrer"><Icon n="chat" />카카오맵</a><a href={mapLinks(store).naver} target="_blank" rel="noreferrer"><Icon n="search" />네이버지도</a></div>}
          </div>
        )}
        {s === 'change' && <CustChangeTodo order={order} />}
        {s === 'proof' && (
          <div className="card pad todo">
            <div className="b">제작 전 시안을 확인해 주세요</div>
            <div className="small muted" style={{ margin: '4px 0 10px' }}>아래 대화에서 시안을 보고, 괜찮으면 확정을, 고칠 곳이 있으면 수정 요청을 눌러 주세요.</div>
            <div className="btns"><button className="btn line sm" onClick={() => setFix(true)}>수정 요청</button><button className="btn pri sm" style={{ flex: 2 }} onClick={() => { act(order.id, 'c', 'proofok'); toast('시안을 확정했어요'); }}>이대로 만들어 주세요</button></div>
          </div>
        )}
        {s === 'requested' && <div className="note" style={{ marginTop: 10 }}>사장님이 확인하고 있어요. 확정되면 알림으로 알려 드려요.</div>}
        {needsPay(order, store) && <PayPrompt order={order} />}
        {s === 'paying' && <div className="note" style={{ marginTop: 10 }}>{order.payMethod === 'card' ? '픽업 때 카드로 결제해요. 사장님이 곧 제작을 시작해요.' : '입금했다고 알렸어요. 사장님이 확인하면 제작을 시작해요.'} <button className="linkbtn" onClick={() => nav(`/c/pay/${order.id}`)}>결제 방법 바꾸기</button></div>}
        {s === 'paid' && <div className="note ok" style={{ marginTop: 10 }}>입금이 확인됐어요. 곧 제작을 시작해요.</div>}
        {s === 'making' && <div className="note ok" style={{ marginTop: 10 }}>케이크를 만들고 있어요.{order.payMethod === 'card' ? ' 결제는 픽업 때 카드로 해요.' : ''}</div>}
        {s === 'ready' && <div className="note ok" style={{ marginTop: 10 }}>케이크가 다 됐어요! {fmtDate(order.o.date)} {order.o.time}에 오세요.</div>}
        {LIVE.includes(s) && (
          <button className="talkgo" onClick={goTalk}>
            <span className="ic"><Icon n="chat" /></span>
            <span className="grow"><b>사장님과 대화</b><small>추가로 묻고 싶은 건 여기서 바로 해요</small></span>
            <span className="go">대화하기 →</span>
          </button>
        )}
        {peak && ['requested', 'change', 'confirmed'].includes(s) && <div className="note pink" style={{ marginTop: 10 }}>성수기 날짜 주문이라 <b>주문 변경이 어려워요</b>. 꼭 필요하면 사장님께 메시지로 물어봐 주세요.</div>}
        <Thread order={order} role="c" onCounter={() => setChg(true)} />
        {s === 'done' && !order.review && (
          <div className="card pad" style={{ marginTop: 12 }}>
            <div className="b">후기를 남겨 주세요</div>
            <div className="row" style={{ margin: '8px 0' }}>{[1, 2, 3, 4, 5].map((k) => <button key={k} onClick={() => setStars(k)} aria-label={`${k}점`}><Icon n="star" style={{ width: 30, height: 30, fill: k <= stars ? 'var(--candle)' : 'none', stroke: 'var(--candle)' }} /></button>)}</div>
            <textarea className="inp" value={rv} onChange={(e) => setRv(e.target.value)} placeholder="미리보기랑 얼마나 비슷했나요?" maxLength={200} />
            <button className="btn pri block" style={{ marginTop: 8 }} onClick={() => { act(order.id, 'c', 'review', { stars, text: rv.trim() || '좋았어요!' }); toast('후기 고마워요!'); }}>후기 올리기</button>
          </div>
        )}
        {order.review && <div className="card pad" style={{ marginTop: 12 }}><Stars n={order.review.stars} /><div className="small" style={{ marginTop: 4 }}>{order.review.text}</div></div>}
        <div className="row wrap" style={{ marginTop: 14 }}>
          {canChange && <button className="btn line sm" onClick={() => setChg(true)}><Icon n="edit" size="sm" />수정 요청 보내기</button>}
          {order.gift && <button className="btn sec sm" onClick={async () => { const url = await giftLink(order); const r = await shareText({ title: '케이크 선물이 도착했어요', text: `${order.gift.to}님, ${order.gift.from || '친구'}님이 보낸 케이크 선물이 도착했어요!`, url }); if (r === 'copied') toast('선물 카드 링크를 복사했어요'); }}><Icon n="gift" size="sm" />선물 카드 보내기</button>}
          {store && <a className="btn line sm" href={mapLinks(store).route} target="_blank" rel="noreferrer"><Icon n="pin" size="sm" />길찾기</a>}
          <button className="btn ghost sm" onClick={() => nav(`/store/${order.storeId}`)}>가게 보기</button>
          {['done', 'canceled', 'declined', 'external'].includes(s) && <button className="btn sec sm" onClick={() => reorder(order)}><Icon n="refresh" size="sm" />다시 주문</button>}
          {['requested', 'change'].includes(s) && <button className="btn danger sm" onClick={() => { if (confirm('주문 요청을 취소할까요?')) { act(order.id, 'c', 'cancel'); toast('주문을 취소했어요'); } }}>주문 취소</button>}
        </div>
        <div style={{ height: 12 }} />
      </div>
      {s !== 'external' && !['declined', 'canceled'].includes(s) && <Composer order={order} role="c" quick={s === 'done' ? [] : C_QUICK} />}
      <ChangeSheet open={chg} onClose={() => setChg(false)} order={order} role="c" store={store} />
      <ProofFixSheet open={fix} onClose={() => setFix(false)} order={order} />
    </div>
  );
}
// 지난 주문으로 다시 주문: 같은 가게 · 같은 옵션(참고 사진 포함)으로 주문서를 채워서 열고, 날짜만 비운다
// 주문 번호만 넘기고 주문서 화면에서 저장된 주문을 읽는다 (사진을 주소에 싣지 않게) · 예전 ?from= 주소도 그대로 열린다
export function reorder(order) {
  nav(`/order/${order.storeId}?again=${encodeURIComponent(order.id)}`);
}

// ───────── 사장님 화면 ─────────
// 수정 제안 보내기(사장님) · 수정 요청 보내기(손님) — 같은 모양의 시트
// 고칠 수 있는 것: 날짜·시간 · 사이즈·맛·옵션 · 문구·문구 위치 · 금액(사장님) · 메모. 상대가 '이대로 확정'하면 그대로 확정
export function ChangeSheet({ open, onClose, order, role, store }) {
  const st = useApp();
  const owner = role === 'o';
  const pending = order.status === 'change' ? order.proposedPatch || {} : {};
  const base = { ...order.o, ...pending };
  const [p, setP] = useState({});
  const [price, setPrice] = useState(0);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (open) { setP({}); setPrice(order.proposedPrice ?? order.finalPrice ?? order.est?.lo ?? 0); setMsg(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = { ...base, ...p };
  const patch = { ...pending, ...p };
  const changes = changeList(order.o, patch);
  const est = store ? estimate(store, cur) : order.est || { lo: 0, hi: 0 };
  const price0 = order.finalPrice ?? order.est?.lo ?? 0;
  const priceChanged = owner && price !== price0;
  const sizes = sizesOf(store, SIZES);
  const flavors = flavorsOf(store, store?.styles?.includes('rice') && !store?.styles?.includes('lettering'));
  const addons = addonsOf(store);
  const posList = textPosOf(store);
  const round = (order.changeRound || 0) + 1;
  const set = (q) => setP((x) => ({ ...x, ...q }));
  const tog = (id) => { const l = cur.addons || []; set({ addons: l.includes(id) ? l.filter((y) => y !== id) : [...l, id] }); };
  const send = () => {
    if (!changes.length && !priceChanged && !msg.trim()) { toast('바꿀 칸을 고쳐 주세요'); return; }
    act(order.id, role, 'change', { price: owner ? price : null, est: owner ? null : est, patch, changes, msg: msg.trim(), round });
    onClose();
    toast(owner ? '손님에게 수정 제안을 보냈어요' : '사장님께 수정 요청을 보냈어요');
  };
  const plain = cur.orderType === 'plain';
  // 12/07: 사장님이 말로 적으면 AI가 주문서 칸을 고친다 (키 없으면 날짜·시간·사이즈·문구·금액만 기본 읽기)
  const [words, setWords] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDone, setAiDone] = useState('');
  const runAi = async () => {
    const w = words.trim();
    if (w.length < 2) { toast('어떻게 고칠지 적어 주세요'); return; }
    setAiBusy(true);
    let r; let how = 'AI';
    try { r = st.settings.claudeKey ? await aiChangeOrder(st.settings.claudeKey, cur, w, price) : (how = '기본 읽기', ruleChangeOrder(cur, w)); }
    catch (e) { r = ruleChangeOrder(cur, w); how = `기본 읽기 (${e.message})`; }
    const q = {};
    if (r.date) q.date = r.date;
    if (r.time) q.time = r.time;
    if (r.size && sizes.some((z) => z.id === r.size)) q.size = r.size;
    if (r.flavor) q.flavor = r.flavor;
    if (r.cream) q.cream = r.cream;
    if (r.text) Object.assign(q, { text: r.text, noText: false, textOk: null });
    if (r.plateText) Object.assign(q, { plateText: r.plateText, extras: [...new Set([...(cur.extras || []), 'plate'])] });
    if (r.request) q.request = [cur.request, r.request].filter(Boolean).join(' / ');
    set(q);
    if (r.price > 0) setPrice(r.price);
    if (r.msg) setMsg(r.msg.slice(0, 200));
    setAiDone(Object.keys(q).length || r.price > 0 ? `${how}로 주문서를 고쳤어요. 아래 노란 줄을 확인하고 보내 주세요` : `${how}로 바꿀 칸을 찾지 못했어요. 아래에서 직접 고쳐 주세요`);
    setAiBusy(false);
  };
  useEffect(() => { if (open) { setWords(''); setAiDone(''); } }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={`${owner ? '수정 제안 보내기' : '수정 요청 보내기'} · 수정 ${round}번째`} footer={<button className={`btn ${owner ? 'ok' : 'pri'} block`} onClick={send}>{owner ? `손님에게 보내기 · ${won(price || 0)}` : `수정 요청 보내기 · 예상 ${range(est.lo, est.hi, true)}`}</button>}>
      {owner && (
        <div className="aichg">
          <b>무엇을 바꿀지 말로 적어 주세요</b>
          <textarea className="inp" rows={3} value={words} onChange={(e) => setWords(e.target.value)} maxLength={300} placeholder={'예) 픽업 12/24 오후 3시로, 문구 "사랑해 엄마"로 바꾸고 2호로 올려서 52,000원'} />
          <button className="btn ok sm block" disabled={aiBusy} onClick={runAi}><Icon n="wand" size="sm" />{aiBusy ? 'AI가 주문서를 고치는 중…' : 'AI로 주문서 고치기'}</button>
          {aiDone && <div className="xs" style={{ marginTop: 6, fontWeight: 600 }}>{aiDone}</div>}
          <div className="xs muted" style={{ marginTop: 6 }}>보내면 손님이 고친 주문서를 확인해요. 손님이 [확인했어요]를 누르면 사장님이 마지막으로 승인해요.</div>
        </div>
      )}
      <div className="small muted">{owner ? '직접 고칠 칸이 있으면 아래에서 고쳐 주세요.' : '바꿀 칸만 고쳐 주세요. 바뀐 칸이 색으로 표시돼 사장님에게 가요.'}</div>
      {afterPayOf(order) && <div className="paynote2">결제 뒤 수정이에요. 금액이 바뀌면 차액은 사장님과 따로 정해요.</div>}
      {owner && <><div className="lbl">금액</div><div className="pricerow" style={{ border: 0, padding: 0 }}><PriceInput value={price} onChange={(v) => setPrice(v ?? 0)} /></div></>}
      <div className="lbl">픽업 날짜 · 시간</div>
      <div className="row"><input type="date" className="inp grow" value={cur.date || ''} onChange={(e) => set({ date: e.target.value })} /><input type="time" className="inp" style={{ width: 148, flex: 'none' }} value={cur.time || ''} onChange={(e) => set({ time: e.target.value })} /></div>
      {sizes.length > 0 && <><div className="lbl">사이즈</div><div className="chips wrap">{sizes.map((z) => <button key={z.id} className={`chip sm ${cur.size === z.id ? 'on' : ''}`} onClick={() => set({ size: z.id })}>{z.name}</button>)}</div></>}
      {!plain && <><div className="lbl">맛</div><div className="chips wrap">{flavors.map((fl) => <button key={fl.id} className={`chip sm ${cur.flavor === fl.id ? 'on' : ''}`} onClick={() => set({ flavor: fl.id, flavorName: fl.custom ? fl.name : undefined })}>{fl.name}</button>)}</div></>}
      {!plain && addons.length > 0 && <><div className="lbl">추가 옵션</div><div className="chips wrap">{addons.map((x) => <button key={x.id} className={`chip sm ${(cur.addons || []).includes(x.id) ? 'on' : ''}`} onClick={() => tog(x.id)}>{x.name}</button>)}</div></>}
      {!plain && (<>
        <div className="lbl">케이크 문구</div>
        <input className="inp" value={cur.noText ? '' : cur.text || ''} onChange={(e) => set({ text: e.target.value, noText: !e.target.value, textOk: null })} placeholder="문구 없음" maxLength={40} />
        {!cur.noText && posList.length > 0 && <><div className="lbl">문구 위치</div><TextPos value={cur} list={posList} onChange={set} showPrice={false} /></>}
        <div className="lbl">판 문구</div>
        <input className="inp" value={cur.plateText || ''} onChange={(e) => set({ plateText: e.target.value, extras: e.target.value ? [...new Set([...(cur.extras || []), 'plate'])] : (cur.extras || []).filter((y) => y !== 'plate') })} placeholder="없음" maxLength={24} />
      </>)}
      <div className="lbl">메모</div>
      <textarea className="inp" value={cur.request || ''} onChange={(e) => set({ request: e.target.value })} maxLength={200} placeholder="예) 글씨는 조금 크게" />
      <div className="lbl">{owner ? '손님께 한마디' : '사장님께 한마디'} <span className="xs muted">(선택)</span></div>
      <textarea className="inp" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} placeholder={owner ? '예) 캐릭터는 비슷한 느낌으로 그려 드려요' : '예) 날짜만 하루 미뤄 주세요'} />
      {(changes.length > 0 || priceChanged) && <div className="note pink" style={{ marginTop: 8 }}>바뀌는 점: <b>{[...changes.map((c) => `${c.k} ${c.from} → ${c.to}`), priceChanged && `금액 ${won(price0)} → ${won(price)}`].filter(Boolean).join(', ')}</b></div>}
    </Sheet>
  );
}
// 주문서 크게 보기: 모든 칸 + 문구 한 글자씩 + 금액 내역 · 글씨 크게/작게
function PaperZoom({ order, onClose }) {
  const [z, setZ] = useState(1.2);
  return (
    <div className="pzoom fadeup" role="dialog" aria-modal="true" aria-label="주문서 크게 보기">
      <div className="pzbar">
        <b className="grow">주문서 크게 보기</b>
        <button onClick={() => setZ(Math.max(1, +(z - 0.15).toFixed(2)))} aria-label="작게">가−</button>
        <button onClick={() => setZ(Math.min(1.8, +(z + 0.15).toFixed(2)))} aria-label="크게">가+</button>
        <button className="x" onClick={onClose} aria-label="닫기"><Icon n="close" /></button>
      </div>
      <div className="pzbody"><div style={{ zoom: z }}><OrderPaper order={order} zoom /></div></div>
    </div>
  );
}
// 12/07: 사장님이 '손님 화면'으로 보기 — 손님이 보는 그대로(요약 · 최종 내용 · 할 일 · 대화)
// 12/11: 시연용 — 여기서 손님 버튼(확인했어요 · 결제 · 시안 확정 · 후기)을 누르면 실제로 주문에 반영되고 사장님 화면으로 돌아간다.
//   그래서 사장님 혼자서 1~5단계(요청 → 확정 → 결제 → 제작 → 픽업)를 끝까지 이어서 보여 줄 수 있다.
const C_NOTE = { requested: '사장님이 확인하고 있어요. 확정되면 알림으로 알려 드려요.', paying: '입금했다고 알렸어요. 사장님이 확인하면 제작을 시작해요.', paid: '입금이 확인됐어요. 곧 제작을 시작해요.', making: '케이크를 만들고 있어요.', ready: '케이크가 다 됐어요! 정한 시간에 오세요.', done: '픽업 완료 · 맛있게 드세요!' };
function CustPreview({ order, onClose }) {
  const [open, setOpen] = useState(false);
  const s = order.status;
  const doC = (t, data) => { act(order.id, 'c', t, data); toast(`고객이 보냈어요 · 사장님용으로 넘어가요`, 2400); };
  // 손님 쪽에서 무엇이든 보내면(할 일 카드 · 대화 속 버튼) 잠깐 뒤 사장님 화면으로 돌아간다
  const n0 = useRef(order.ev?.length || 0);
  const n = order.ev?.length || 0;
  useEffect(() => { if (n > n0.current) { const tm = setTimeout(onClose, 800); return () => clearTimeout(tm); } return undefined; }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cpv fadeup" role="dialog" aria-modal="true" aria-label="손님 화면 시연">
      <div className="cpv-bar"><b className="grow">고객용 화면 (시연)</b><button className="cpv-back" onClick={onClose}>사장님용으로 넘어가기 →</button></div>
      <div className="cpv-phone th-c">
        <div className="cpv-head"><b>{order.storeName}</b><StatusTag status={s} paid={order.paid} /></div>
        <div className="scroll pad room cpv-body">
          <Summary order={order} role="c" open={open} setOpen={setOpen} stepSel={null} onStep={() => {}} />
          <FinalPin order={order} />
          {s === 'change' && order.proposedBy !== 'c' && !order.custOk && !order.redo ? (
            <div className="card pad todo">
              <div className="b">사장님이 주문서를 고쳤어요. 확인해 주세요</div>
              <div className="small muted" style={{ margin: '4px 0 8px' }}>수정 {order.changeRound || 1}번째 · 바뀐 칸은 아래 수정 카드에서 노란색으로 보여요.</div>
              {order.proposedPrice != null && <div className="kv"><span>사장님이 정한 금액</span><b className="pink">{won(order.proposedPrice)}</b></div>}
              <div className="btns" style={{ marginTop: 10 }}><button className="btn line sm" onClick={() => doC('cfix', { msg: '글씨를 조금 더 크게 해 주세요' })}>다시 고쳐 주세요</button><button className="btn pri sm" style={{ flex: 2 }} onClick={() => doC('cok', {}, 'change')}>확인했어요</button></div>
            </div>
          ) : s === 'change' ? <CustChangeTodo order={order} preview />
          : s === 'confirmed' ? (
            <div className="card pad todo">
              <div className="b">주문이 확정됐어요 · 결제 방법을 골라 주세요</div>
              <div className="kv" style={{ marginTop: 6 }}><span>확정 금액</span><b className="pink">{won(order.finalPrice)}</b></div>
              <div className="btns" style={{ marginTop: 10 }}><button className="btn line sm" onClick={() => doC('paymethod', { method: 'card' }, 'paying')}>픽업 때 카드</button><button className="btn pri sm" style={{ flex: 2 }} onClick={() => doC('paymethod', { method: 'transfer', sent: true }, 'paying')}>현금 이체 · 입금했어요</button></div>
              <div className="xs muted" style={{ marginTop: 6 }}>시연이라 실제로 돈이 나가지 않아요.</div>
            </div>
          ) : s === 'proof' ? (
            <div className="card pad todo">
              <div className="b">제작 전 시안을 확인해 주세요</div>
              <div className="btns" style={{ marginTop: 10 }}><button className="btn line sm" onClick={() => doC('prooffix', { tags: ['글씨 크기'], msg: '글씨를 조금 더 크게 해 주세요' }, 'making')}>수정 요청</button><button className="btn pri sm" style={{ flex: 2 }} onClick={() => doC('proofok', {}, 'making')}>이대로 만들어 주세요</button></div>
            </div>
          ) : s === 'done' && !order.review ? (
            <div className="card pad todo">
              <div className="b">{C_NOTE.done}</div>
              <button className="btn pri block sm" style={{ marginTop: 10 }} onClick={() => doC('review', { stars: 5, text: '미리보기랑 똑같이 예쁘게 나왔어요!' })}>후기 남기기 ★★★★★</button>
            </div>
          ) : C_NOTE[s] && <div className="note" style={{ marginTop: 10 }}>{C_NOTE[s]}</div>}
          {!custTurnOf(order) && <button className="demobar inpv" onClick={onClose}><span className="grow"><b>사장님용으로 넘어가기 →</b><small>{s === 'done' ? '픽업까지 끝났어요' : '지금은 사장님 차례예요'}</small></span></button>}
          <div className="cpv-thread"><Thread order={{ ...order, ev: (order.ev || []).filter((e) => e.t !== 'ledit') }} role="c" onCounter={() => {}} /></div>
        </div>
      </div>
    </div>
  );
}
// 12/11 시연: 지금 손님 차례인지 (차례면 무엇을 누르면 되는지 알려 준다)
export function custTurnOf(o) {
  if (o.status === 'change' && o.proposedBy !== 'c' && !o.custOk && !o.redo) return '고객이 고친 주문서를 [확인했어요]로 확인해요';
  if (o.status === 'confirmed') return '고객이 결제 방법을 골라요 (현금 이체 · 카드)';
  if (o.status === 'proof') return '고객이 시안을 확인해요';
  return '';
}
// 12/11 시연: 손님 차례에서 멈추지 않게 — 손님 화면을 열어 손님 버튼을 대신 눌러 본다
function DemoGo({ onClick, label }) {
  return <button className="btn sec block sm demogo" onClick={onClick}><Icon n="eye" size="sm" />시연: {label} →</button>;
}
// 사장님 빠른 답장 (수정은 [수정 제안 보내기] 버튼으로 — 수정용 빠른 문장은 두지 않는다)
const O_QUICK = ['주문서 확인했어요! 곧 확정해 드릴게요', '주문 잘 받았어요! 예쁘게 만들어 드릴게요 :)'];
// 픽업 완료 → 장부에 넣고 그 날짜가 열린 달력으로 (방금 넣은 줄은 2초 동안 강조)
export function pickupDone(o) {
  act(o.id, 'o', 'advance', { to: 'done' });
  toast('장부에 넣었어요');
  nav(`/o/sales?day=${o.o.date}&hl=${encodeURIComponent(o.id)}`);
}
export function OwnerOrderDetail({ params, path }) {
  const st = useApp();
  const o = st.orders.find((x) => x.id === params.id);
  const [price, setPrice] = useState(null);
  const [msg, setMsg] = useState('');
  const [stepSel, setStepSel] = useState(null); // 눌러서 다시 보는 단계 (0~4)
  const [zoom, setZoom] = useState(false); // 주문서 크게 보기
  const [chg, setChg] = useState(false); // 수정 제안 보내기
  const [pv, setPv] = useState(false); // 손님 화면 연습
  useEffect(() => { if (queryOf(path || '').get('edit')) setChg(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sc = useRef(null);
  const n = o?.ev?.length || 0;
  // 새 요청이면 종이 주문서가 먼저 보이게 맨 위, 그 뒤로는 대화 맨 아래로
  useEffect(() => { if (o) { markSeen(o.id, 'o'); readLink('o', `/o/order/${o.id}`); } sc.current?.scrollTo({ top: o?.status === 'requested' && n <= 2 ? 0 : 1e6, behavior: 'smooth' }); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (o) setPrice(o.finalPrice ?? o.proposedPrice ?? o.est?.lo ?? 0); }, [o?.status, o?.est?.lo]); // eslint-disable-line react-hooks/exhaustive-deps
  const store = useMemo(() => (st.shop ? shopToStore(st.shop, 'partner') : null), [st.shop]);
  if (!o) return <div className="screen"><Header title="주문" fallback="/o/orders" /><Empty>주문을 찾을 수 없어요.</Empty></div>;
  const x = o.o;
  const checks = store ? ruleCheck(store, { ...x, date: null }, {}) : o.checks || [];
  const v = verdictOf(checks);
  const s = o.status;
  const lastFix = [...o.ev].reverse().find((e) => e.t === 'prooffix');
  const myTurn = s === 'change' && o.proposedBy === 'c';
  const sendProof = async (file) => {
    try {
      let key = null;
      if (file) { const el = await loadImage(file); key = 'proof' + Date.now().toString(36); act(o.id, 'o', 'img', { key, d: toDataURL(el, 360, 0.62) }); }
      act(o.id, 'o', 'proof', { img: key, msg: msg.trim() || (file ? '이렇게 만들 예정이에요. 확인 부탁드려요!' : '앱 시안 그대로 만들 예정이에요. 확인 부탁드려요!') });
      setMsg(''); toast('시안을 보냈어요. 손님이 확정하면 알려 드려요');
    } catch { toast('사진을 읽지 못했어요'); }
  };
  const payok = () => { act(o.id, 'o', 'payok'); toast(o.payMethod === 'card' ? '제작을 시작했어요' : '입금 확인 · 제작을 시작했어요'); };
  return (
    <div className="screen">
      <Header title={`${maskName(o.customer?.name)}님 주문`} fallback="/o/orders" right={<span style={{ marginRight: 10 }}><StatusTag status={s} owner /></span>} />
      <div className="scroll pad room" ref={sc}>
        {/* 위: 5단계 진행 막대(눌러서 단계 설명 · 있었던 일) · 가운데: 종이 주문서 (크게 보기) */}
        <div className="card ownsteps"><Steps order={o} onPick={setStepSel} sel={stepSel} /></div>
        <FinalPin order={o} />
        <button className="btn line block sm cpv-open" onClick={() => setPv(true)}><Icon n="eye" size="sm" />고객용 화면으로 넘어가기 (시연)</button>
        {stepSel != null && <StepDetail order={o} i={stepSel} onClose={() => setStepSel(null)} />}
        <div className="paperwrap">
          <OrderPaper order={o} />
          <button className="zoombtn" onClick={() => setZoom(true)}><Icon n="search" size="sm" />주문서 크게 보기</button>
        </div>
        {s === 'requested' && (
          <div className="card pad todo newreq">
            {!v.ok && <ul className="rules" style={{ marginBottom: 8 }}>{checks.filter((c) => !c.ok).map((c, i) => <li key={i} className="w"><i>!</i><span>{c.t}</span></li>)}</ul>}
            {isPeak(store, x.date) && <div className="note pink" style={{ marginBottom: 8 }}>성수기 날짜 주문이에요 · 손님은 주문을 바꿀 수 없어요</div>}
            <div className="row"><span className="grow"><b>최종 금액</b><div className="xs muted">손님에게는 예상가 {range(o.est?.lo, o.est?.hi, true)}로 보였어요</div></span><div className="pricerow" style={{ border: 0, padding: 0 }}><PriceInput value={price} onChange={(vv) => setPrice(vv ?? 0)} /></div></div>
            <div className="btns" style={{ marginTop: 10 }}>
              <button className="btn ghost" onClick={() => { if (confirm('이 주문을 거절할까요?')) { act(o.id, 'o', 'decline'); toast('주문을 거절했어요'); } }}>거절</button>
              <button className="btn line" onClick={() => setChg(true)}><Icon n="edit" size="sm" />수정 제안 보내기</button>
            </div>
            <button className="btn ok block" style={{ marginTop: 8 }} onClick={() => { act(o.id, 'o', 'approve', { price }); toast('주문을 확정했어요 · 손님에게 결제 방법을 고르라고 알렸어요'); }}>주문 받기(확정) · {man(price || 0)}</button>
          </div>
        )}
        {s === 'change' && (myTurn ? (
          <div className="card pad todo">
            <div className="b">손님이 주문서 수정을 요청했어요. 확인해 주세요</div>
            <div className="small muted" style={{ margin: '4px 0 8px' }}>수정 {o.changeRound || 1}번째 · 아래 대화의 수정 카드에서 바뀐 주문서를 볼 수 있어요.</div>
            <div className="btns"><button className="btn line sm" onClick={() => setChg(true)}>수정 제안 보내기</button><button className="btn ok sm" style={{ flex: 2 }} onClick={() => { act(o.id, 'o', 'accept'); toast('손님 안으로 확정했어요'); }}>이대로 확정</button></div>
          </div>
        ) : o.custOk ? (
          <div className="card pad todo newreq">
            <div className="b">손님이 고친 주문서를 확인했어요</div>
            <div className="small muted" style={{ margin: '4px 0 8px' }}>마지막으로 승인하면 고친 주문서{o.proposedPrice != null ? `(${won(o.proposedPrice)})` : ''}로 확정돼요.</div>
            <button className="btn ok block" onClick={() => { act(o.id, 'o', 'accept', { final: true }); toast('최종 승인했어요 · 고친 주문서로 확정됐어요'); }}>최종 승인</button>
          </div>
        ) : o.redo ? (
          <div className="card pad todo">
            <div className="b">손님이 다시 고쳐 달래요</div>
            <div className="note pink" style={{ margin: '6px 0 8px' }}>“{o.redo}”</div>
            <button className="btn line block sm" onClick={() => setChg(true)}><Icon n="edit" size="sm" />다시 고쳐서 보내기 (수정 {(o.changeRound || 0) + 1}번째)</button>
          </div>
        ) : <div className="note warn" style={{ marginTop: 10 }}>손님에게 고친 주문서{o.proposedPrice != null ? `(${won(o.proposedPrice)})` : ''}를 보냈어요. 손님이 확인하면 최종 승인 버튼이 생겨요.<DemoGo onClick={() => setPv(true)} label="손님 화면에서 [확인했어요] 누르기" /></div>)}
        {s === 'confirmed' && (
          <div className="card pad todo">
            <div className="row"><span className="grow b">확정됐어요 · 손님이 결제 방법을 고르고 있어요</span></div>
            <div className="row" style={{ marginTop: 8 }}><span className="grow small muted">확정 금액</span><b className="pink" style={{ fontSize: 18 }}>{won(o.finalPrice)}</b></div>
            <DemoGo onClick={() => setPv(true)} label="손님 화면에서 결제하기" />
            <button className="btn line block sm" style={{ marginTop: 8 }} onClick={payok}>먼저 입금 확인 · 제작 시작</button>
          </div>
        )}
        {s === 'paying' && (
          <div className="card pad todo newreq">
            <div className="b">결제 방법: {PAY_NAME[o.payMethod] || '현금 이체'}{o.payMethod !== 'card' ? ' · 입금했대요' : ''}</div>
            <div className="small muted" style={{ margin: '4px 0 8px' }}>{o.payMethod === 'card' ? '픽업 때 카드로 받아요. 준비되면 제작을 시작해 주세요.' : '통장에 들어왔는지 확인하고 눌러 주세요.'}</div>
            <div className="row"><span className="grow small muted">확정 금액</span><b className="pink" style={{ fontSize: 18 }}>{won(o.finalPrice)}</b></div>
            <button className="btn go block" style={{ marginTop: 10 }} onClick={payok}>{o.payMethod === 'card' ? '제작 시작 →' : '입금 확인 · 제작 시작 →'}</button>
          </div>
        )}
        {s === 'paid' && (
          <div className="card pad todo">
            <div className="b">입금 확인됐어요</div>
            <button className="btn go block" style={{ marginTop: 10 }} onClick={() => { act(o.id, 'o', 'advance', { to: 'making' }); toast('제작을 시작했어요'); }}>제작 시작 →</button>
          </div>
        )}
        {s === 'proof' && <div className="note warn" style={{ marginTop: 10 }}>손님이 시안을 확인하고 있어요. 확정하거나 수정 요청하면 알려 드려요.<DemoGo onClick={() => setPv(true)} label="손님 화면에서 시안 확정하기" /></div>}
        {s === 'making' && (
          <div className="card pad todo">
            <div className="row"><span className="grow b">{o.needProof ? '손님이 시안 수정을 요청했어요' : '제작 중이에요'}</span><span className="tag mute">{PAY_NAME[o.payMethod] || '결제'}{o.paid ? ' ✓' : ''}</span></div>
            {o.needProof && lastFix && <div className="note pink" style={{ marginTop: 6 }}>{evText(lastFix, o)}</div>}
            <input className="inp" style={{ marginTop: 8 }} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="시안과 함께 보낼 말 (선택)" maxLength={200} />
            <div className="btns" style={{ marginTop: 8 }}>
              <PhotoPick className="btn line sm" onPick={sendProof}><Icon n="image" size="sm" />시안 사진 보내기</PhotoPick>
              <button className="btn line sm" onClick={() => sendProof(null)}><Icon n="cake" size="sm" />앱 시안으로 확인받기</button>
            </div>
            <button className="btn go block" style={{ marginTop: 10 }} onClick={() => { act(o.id, 'o', 'advance', { to: 'ready' }); toast('손님에게 케이크가 다 됐다고 알렸어요'); }}>제작 완료 · 픽업 준비 →</button>
          </div>
        )}
        {s === 'ready' && (
          <div className="card pad todo">
            <div className="row"><span className="grow b">픽업을 기다리고 있어요</span>{o.payMethod === 'card' && <span className="tag pink">픽업 때 카드 결제</span>}</div>
            <button className="btn go block" style={{ marginTop: 10 }} onClick={() => pickupDone(o)}>픽업 완료 →</button>
          </div>
        )}
        {LIVE.includes(s) && s !== 'ready' && <button className="btn line block sm" style={{ marginTop: 10 }} onClick={() => setChg(true)}><Icon n="edit" size="sm" />수정 제안 보내기</button>}
        {o.review && <div className="card pad" style={{ marginTop: 12 }}><div className="b small">손님 후기</div><Stars n={o.review.stars} /><div className="small">{o.review.text}</div></div>}
        {['done', 'ready', 'making'].includes(s) && st.shop && (st.shop.portfolio.some((p) => p.fromOrder === o.id)
          ? <div className="note ok" style={{ marginTop: 12 }}>이 케이크는 가게 작품에 들어가 있어요</div>
          : <button className="btn sec block sm" style={{ marginTop: 12 }} onClick={() => { const { date, time, request, allergy, ...d } = x; patchShop((sh) => ({ portfolio: [{ id: 'p' + Date.now(), fromOrder: o.id, design: d, caption: `${sizeOf(x.size).name} ${designOf(x.design).name}`, src: (o.proofImg && o.imgs?.[o.proofImg]) || undefined }, ...sh.portfolio].slice(0, 12) })); toast('가게 작품에 추가했어요'); }}><Icon n="image" size="sm" /> 이 케이크를 가게 작품에 추가</button>)}
        {LIVE.includes(s) && <button className="btn line block sm" style={{ marginTop: 12 }} onClick={async () => { const ok = await copyText(pickupNotice(o, st.shop)); toast(ok ? '픽업 전 안내를 복사했어요. 손님 카톡에 붙여 넣어 주세요' : '복사하지 못했어요'); }}><Icon n="copy" size="sm" />픽업 전 안내 복사 (시간 · 위치 · 보관법 · 초)</button>}
        <Thread order={o} role="o" onCounter={() => setChg(true)} />
        {o.customer?.phone && !o.sample && <div className="row" style={{ marginTop: 12 }}><a className="btn xs line" href={`tel:${o.customer.phone}`}><Icon n="phone" size="sm" />전화</a><a className="btn xs line" href={`sms:${o.customer.phone}`}><Icon n="chat" size="sm" />문자</a></div>}
        <div style={{ height: 12 }} />
      </div>
      {custTurnOf(o) && <button className="demobar" onClick={() => setPv(true)}><span className="grow"><b>고객용으로 넘어가기 →</b><small>{custTurnOf(o)}</small></span></button>}
      {!['declined', 'canceled'].includes(s) && <Composer order={o} role="o" quick={s === 'requested' ? O_QUICK.slice(0, 1) : O_QUICK.slice(1)} />}
      {zoom && <PaperZoom order={o} onClose={() => setZoom(false)} />}
      {pv && <Portal><CustPreview order={o} onClose={() => setPv(false)} /></Portal>}
      <ChangeSheet open={chg} onClose={() => setChg(false)} order={o} role="o" store={store} />
    </div>
  );
}
