// 사장님: 손님이 AI로 만든 케이크에 보낸 견적 요청을 보고, 금액과 한마디를 적어 견적을 보낸다.
// 요청은 이 기기 안에서 주고받는다 (손님 화면 ↔ 사장님 화면 체험). 보낸 견적은 손님 '받은 견적'에 '사장님 견적'으로 뜬다.
import { useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { OwnerTabBar } from '../../components/TabBar.jsx';
import { Header, Empty, PriceInput, toast } from '../../components/ui.jsx';
import { useApp, setState } from '../../lib/state.js';
import { nav } from '../../lib/router.js';
import { sizeOf, FLAVORS } from '../../data/catalog.js';
import { won, ago, parseYmd, DOW } from '../../lib/util.js';
import { ownerReqs, ownerQuoteOf, ownerEstimate, sendOwnerQuote, declineOwnerQuote, reqTitle } from '../../lib/quotes.js';

const md = (d) => { const x = parseYmd(d); return `${x.getMonth() + 1}/${x.getDate()}(${DOW[x.getDay()]})`; };
const PICKUPS = ['요청한 시간에 가능해요', '시간은 조금 조정이 필요해요', '하루 전까지 확정해 주세요'];
const NO_REASONS = ['그날은 주문이 꽉 찼어요', '이 디자인은 만들기 어려워요', '픽업 날짜가 너무 가까워요'];
// 손님이 적은 요청사항 (견적 요청 메모 + 주문서 요청)
const reqMemo = (r) => [r.o?.request, r.memo].filter(Boolean).join(' / ');

export function OwnerQuotes() {
  const st = useApp();
  const list = ownerReqs(st);
  if (!st.shop) return <div className="screen"><Header title="견적 요청" fallback="/o" /><Empty icon="store">가게를 먼저 등록해 주세요.</Empty></div>;
  return (
    <div className="screen fade">
      <Header title="견적 요청" fallback="/o" />
      <div className="scroll pad with-tab">
        <p className="small muted" style={{ marginTop: 0 }}>손님이 AI로 만든 케이크 사진으로 견적을 물어봤어요. 금액을 적어 보내면 손님이 골라 주문해요.</p>
        {list.length === 0 && <Empty icon="receipt">아직 온 견적 요청이 없어요.</Empty>}
        {list.map((r) => {
          const q = ownerQuoteOf(st, r);
          const sent = q?.state === 'arrived';
          return (
            <button key={r.id} className="oq-card" onClick={() => nav(`/o/quote/${r.id}`)}>
              <img src={r.src} alt="" />
              <span className="grow">
                <b>{reqTitle(r)}</b>
                <small>{sizeOf(r.o.size).name} · {md(r.o.date)} {r.o.time} 픽업 · {ago(r.at)}</small>
                {reqMemo(r) && <span className="oq-memo">요청사항 · {reqMemo(r)}</span>}
                <span className={`oq-st ${sent ? 'sent' : r.status === 'chosen' || q?.state === 'declined' ? 'closed' : ''}`}>{r.status === 'chosen' ? (r.chosen === st.shop.id ? '손님이 우리 가게를 골랐어요' : '다른 가게로 주문됐어요') : q?.state === 'declined' ? '거절함' : sent ? `보낸 견적 ${won(q.price)}` : '수락 또는 거절을 기다려요'}</span>
              </span>
              <Icon n="right" size="sm" />
            </button>
          );
        })}
      </div>
      <OwnerTabBar current="/o" />
    </div>
  );
}

export function OwnerQuoteReply({ params }) {
  const st = useApp();
  const r = (st.quoteReqs || []).find((x) => x.id === params.id);
  const q = r && ownerQuoteOf(st, r);
  const est = useMemo(() => (r && st.shop ? ownerEstimate(st, r) : null), [r?.id, st.shop?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [price, setPrice] = useState(() => (q?.state === 'arrived' ? q.price : est ? est.lo : null));
  const [msg, setMsg] = useState(() => q?.msg || (r ? `사진처럼 만들 수 있어요.${r.text ? ` 레터링 “${r.text}” 그대로 써 드릴게요.` : ''}` : ''));
  const [pickup, setPickup] = useState(() => q?.pickup || PICKUPS[0]);
  const [noOpen, setNoOpen] = useState(false);
  const [noWhy, setNoWhy] = useState(NO_REASONS[0]);
  if (!r || !q || !st.shop) return <div className="screen"><Header title="견적 요청" fallback="/o/quotes" /><Empty icon="receipt">이 가게로 온 견적 요청이 아니에요.</Empty></div>;
  const sent = q.state === 'arrived';
  const closed = r.status === 'chosen';
  const send = () => {
    if (!price) { toast('금액을 적어 주세요'); return; }
    if (price < 5000 || price > 1000000) { toast('금액을 확인해 주세요 (5천 원 ~ 100만 원)'); return; }
    sendOwnerQuote(r.id, { price, msg: msg.trim(), pickup });
    toast(sent ? '견적을 고쳐서 다시 보냈어요' : '손님에게 견적을 보냈어요');
  };
  const declined = q.state === 'declined';
  const sayNo = () => { declineOwnerQuote(r.id, noWhy); setNoOpen(false); toast('견적 요청을 거절했어요 · 손님에게 이유를 보냈어요'); };
  const o = r.o;
  const memo = reqMemo(r);
  return (
    <div className="screen oq">
      <Header title="견적 요청 보기" fallback="/o/quotes" />
      <div className="scroll pad" style={{ paddingBottom: 130 }}>
        <div className="oq-pic"><img src={r.src} alt="손님이 AI로 만든 케이크" /><span>손님이 AI로 만든 사진</span></div>
        <div className="oq-req"><b>손님 요청사항</b><p>{memo || '따로 적은 요청사항이 없어요.'}</p></div>
        {declined && <div className="note" style={{ marginTop: 10 }}>거절한 요청이에요 · 이유: {q.decline}. 마음이 바뀌면 아래에서 견적을 보내면 돼요.</div>}
        {noOpen && (
          <div className="card pad" style={{ marginTop: 10 }}>
            <b className="small">거절 이유 (손님에게 보여요)</b>
            <div className="chips wrap" style={{ marginTop: 8 }}>{NO_REASONS.map((p) => <button key={p} className={`chip ${noWhy === p ? 'on' : ''}`} onClick={() => setNoWhy(p)}>{p}</button>)}</div>
            <div className="row" style={{ gap: 8, marginTop: 10 }}><button className="btn line grow" onClick={() => setNoOpen(false)}>그만두기</button><button className="btn pri grow" onClick={sayNo}>거절 보내기</button></div>
          </div>
        )}
        <div className="qsum">
          <div><span>케이크</span><b>{reqTitle(r)}</b></div>
          <div><span>크기</span><b>{sizeOf(o.size).name} · {sizeOf(o.size).cm}cm</b></div>
          <div><span>픽업</span><b>{md(o.date)} {o.time}</b></div>
          <div><span>맛</span><b>{FLAVORS.find((f) => f.id === o.flavor)?.name || o.flavor}</b></div>
          <div><span>예산</span><b>{r.budgetName}</b></div>
        </div>
        {est && (
          <div className="oq-est">
            <b>우리 가게 가격표로 계산하면</b>
            {est.lines.map((l) => <div key={l.label}><span>{l.label}</span><span>{l.lo === l.hi ? won(l.lo) : `${won(l.lo)}~${won(l.hi)}`}</span></div>)}
            <div className="tot"><span>합계</span><b>{est.lo === est.hi ? won(est.lo) : `${won(est.lo)}~${won(est.hi)}`}</b></div>
          </div>
        )}
        <div className="qn-lbl">보낼 금액</div>
        <div className="oq-price"><PriceInput value={price} onChange={setPrice} /><span>원</span></div>
        <div className="qn-lbl">픽업</div>
        <div className="chips wrap">{PICKUPS.map((p) => <button key={p} className={`chip ${pickup === p ? 'on' : ''}`} onClick={() => setPickup(p)}>{p}</button>)}</div>
        <div className="qn-lbl">손님에게 한마디</div>
        <textarea className="inp" rows={3} maxLength={120} value={msg} onChange={(e) => setMsg(e.target.value)} />
        {sent && <p className="xs muted" style={{ marginTop: 8 }}>보낸 견적: {won(q.price)} · 손님 화면에 ‘사장님 견적’으로 떠 있어요.</p>}
      </div>
      <div className="stickybar">
        <button className="btn line" onClick={() => { setState({ role: 'customer' }); nav(`/c/quote/${r.id}`); }}>손님 화면</button>
        {!closed && !declined && <button className="btn ghost" onClick={() => setNoOpen(true)}>거절</button>}
        <button className="btn pri grow" disabled={closed} onClick={send}>{closed ? '주문이 끝난 요청이에요' : sent ? '고쳐서 다시 보내기' : `수락 · ${price ? won(price) : '금액'} 견적 보내기`}</button>
      </div>
    </div>
  );
}
