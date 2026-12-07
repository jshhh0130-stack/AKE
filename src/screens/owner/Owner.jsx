import { useEffect, useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { OwnerTabBar } from '../../components/TabBar.jsx';
import { NotiBell } from '../../components/Noti.jsx';
import { Empty, StatusTag, toast, Seg, Sheet, Portal, PriceInput } from '../../components/ui.jsx';
import { useApp, setState, patchShop } from '../../lib/state.js';
import { nav, queryOf, navAfterSheet } from '../../lib/router.js';
import { act, mkEvent, applyEvent, changeList, nextStatus, NEXT_LABEL, OWNER_NAME, ACTIVE, SALES, LIVE, ordersCSV, downloadText, unreadOf, evText, removeSampleOrders } from '../../lib/orders.js';
import { flavorName } from '../../lib/ordertext.js';
import { won, wonKo, fmtDate, mdDate, relDay, ymd, today, addDays, parseYmd, DOW, ago, maskName, man, copyText } from '../../lib/util.js';
import { SIZES, sizeOf, designOf } from '../../data/catalog.js';
import { sizesOf, flavorsOf, addonsOf } from '../../lib/shopMenu.js';
import { shopToStore } from '../../lib/stores.js';
import { readiness } from './Editors.jsx';
import OrderThumb from '../../components/OrderThumb.jsx';
import OrderPaper, { mdhm } from '../../components/OrderPaper.jsx';
import { ChangeSheet, pickupDone } from '../OrderRoom.jsx';
import { askUnread, askLast } from '../../lib/asks.js';
import KakaoPaste from './KakaoPaste.jsx';
import ShotImport from './ShotImport.jsx';
import SrcBadge from '../../components/SrcBadge.jsx';
import { pickupNotice } from '../../lib/ordertext.js';

const amount = (o) => o.finalPrice ?? o.est?.lo ?? 0;
// 목록·오늘 픽업 줄의 다음 단계 버튼: 결제 대기 → 입금 확인 · 제작 시작 / 입금 확인 → 제작 시작 / 제작 중 → 픽업 준비 / 픽업 대기 → 픽업 완료(장부 달력으로)
function nextAct(o) {
  if (o.status === 'paying') {
    const card = o.payMethod === 'card';
    return { label: card ? '제작 시작' : '입금 확인 · 제작 시작', run: () => { act(o.id, 'o', 'payok'); toast(card ? '제작을 시작해요' : '입금 확인 · 제작을 시작해요'); } };
  }
  if (o.status === 'ready') return { label: '픽업 완료', run: () => pickupDone(o) };
  const n = nextStatus(o.status);
  return n ? { label: NEXT_LABEL[o.status], run: () => { act(o.id, 'o', 'advance', { to: n }); toast(`${NEXT_LABEL[o.status]} 처리했어요`); } } : null;
}
// 시간대별 인사말 (11/23 UI): 아침 05~11시 · 낮 11~17시 · 저녁·밤 17~05시. 한 시간 동안은 같은 말을 보여 준다.
const GREET = {
  am: ['좋은 아침이에요, 사장님!', '오븐 예열 완료! 오늘도 화이팅', '오늘 첫 케이크, 기분 좋게!', '아침 크림이 제일 예쁘게 올라가요'],
  day: ['오늘도 달콤한 하루 되세요', '점심은 꼭 챙겨 드세요!', '오후 픽업 전, 잠깐 숨 돌려요', '누군가의 생일이 완성되는 중!'],
  pm: ['늦은 밤까지 화이팅하시네요!', '오늘 하루도 수고 많으셨어요', '내일 픽업, 미리 체크해 볼까요?', '오늘 케이크로 누군가 웃고 있어요', '마감까지 조금만 더 힘내요!'],
};
function greeting(d = new Date(), k = 0) {
  const h = d.getHours();
  const list = h >= 5 && h < 11 ? GREET.am : h >= 11 && h < 17 ? GREET.day : GREET.pm;
  return list[k % list.length]; // 처음엔 무작위, 누르면 다음 인사말
}
function useShopOrders() {
  const st = useApp();
  const list = st.shop ? st.orders.filter((o) => o.storeId === st.shop.id) : [];
  return { st, shop: st.shop, list };
}
function NoShop() {
  return <div className="screen"><Empty icon="store">아직 등록한 가게가 없어요.<div style={{ marginTop: 14 }}><button className="btn pri" onClick={() => nav('/o/setup', { replace: true })}>가게 등록하기</button></div></Empty></div>;
}

// 12/07: 새 요청 카드에 손님 요청사항을 바로 보이게 (수락·거절 전에 읽도록)
function ReqMemo({ o }) {
  const t = [o.o.request, o.o.allergy && `알레르기: ${o.o.allergy}`].filter(Boolean).join(' / ');
  return <div className="reqmemo"><b>요청사항</b><span>{t || '따로 적은 요청사항이 없어요'}</span></div>;
}

export function OCard({ o, quick = true, list = false }) {
  const st = useApp();
  const nx = nextAct(o);
  const needDeposit = (st.shop?.ops?.deposit || 0) > 0 && LIVE.includes(o.status);
  const un = unreadOf(o, 'o');
  const last = [...(o.ev || [])].reverse().find((e) => e.t !== 'img' && e.by !== 'o');
  const req = o.status === 'requested';
  const price = o.finalPrice != null ? o.finalPrice : o.est?.lo;
  const decline = () => { if (confirm('이 주문을 거절할까요?')) { act(o.id, 'o', 'decline'); toast('주문을 거절했어요'); } };
  const approve = () => { act(o.id, 'o', 'approve', { price: o.est.lo }); toast(`주문을 받았어요 · ${won(o.est.lo)} 확정 · 손님에게 '주문되었습니다'를 보냈어요`); nav(`/o/order/${o.id}`); };
  // 주문·대화 목록: [이름 · 픽업 시간] / [사진] 크기·맛 “문구” 금액 / [거절][수락하고 금액 보내기]
  if (list) {
    return (
      <div className={`ocard oc3 ${['declined', 'canceled'].includes(o.status) ? 'dim' : ''}`} role="button" onClick={() => nav(`/o/order/${o.id}`)}>
        <div className="top"><b>{maskName(o.customer?.name)}{o.sample && <span className="tag mute">예시</span>}<SrcBadge order={o} /></b><span>{mdDate(o.o.date)} {o.o.time} 픽업</span></div>
        <div className="mid">
          <div className="th round"><OrderThumb order={o} /></div>
          <div className="grow" style={{ minWidth: 0 }}><small>{sizeOf(o.o.size).name} · {flavorName(o.o)}</small><div className="tx">{o.o.noText ? '문구 없음' : `“${o.o.text}”`}</div></div>
          <b className="pr">{man(price || 0)}</b>
        </div>
        {un > 0 && last && !req && <div className="lastmsg"><span className="un">{un}</span><span>{evText(last, o).split('\n')[0]}</span></div>}
        {req && <ReqMemo o={o} />}
        {quick && req && (
          <div className="acts3" onClick={(e) => e.stopPropagation()}>
            <button className="btn sm ghost" onClick={decline}>거절</button>
            <button className="btn sm line" onClick={() => nav(`/o/order/${o.id}?edit=1`)}><Icon n="edit" size="sm" />수정 제안</button>
            <button className="btn sm ok2" onClick={approve}>주문 받기 · {man(o.est.lo)}</button>
          </div>
        )}
        {!req && <div className={`stline ${['declined', 'canceled'].includes(o.status) ? 'no' : ''}`}>{o.status === 'declined' ? '거절함' : o.status === 'canceled' ? '손님이 취소했어요' : o.status === 'done' ? '✓ 픽업 완료' : `✓ ${OWNER_NAME[o.status] || ''}${needDeposit ? (o.paid ? ' · 입금 완료' : ' · 입금 전') : ''}`}</div>}
        {quick && nx && !req && (
          <div className="acts2" onClick={(e) => e.stopPropagation()}><button className="btn sm ok2" onClick={nx.run}>{nx.label} →</button></div>
        )}
      </div>
    );
  }
  return (
    <div className="ocard oc2" role="button" onClick={() => nav(`/o/order/${o.id}`)}>
      <div className="oc-top">
        <div className="th round"><OrderThumb order={o} /></div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="t1"><span className="grow">{maskName(o.customer?.name)}{o.sample && <span className="tag mute" style={{ marginLeft: 4 }}>예시</span>}</span>{req ? <small className="when">{mdDate(o.o.date)} {o.o.time}</small> : <StatusTag status={o.status} owner />}</div>
          <div className="t2">{sizeOf(o.o.size).name} · {o.o.noText ? '문구 없음' : `“${o.o.text}”`}</div>
          {!req && <div className="t2">{relDay(o.o.date)} {o.o.time} · <b style={{ color: 'var(--ink)' }}>{won(price || 0)}</b>{needDeposit && <> · <span className={`tag ${o.paid ? 'pink' : 'warn'}`}>{o.paid ? '입금 완료' : '입금 전'}</span></>}</div>}
          {un > 0 && last && !req && <div className="lastmsg"><span className="un">{un}</span><span>{evText(last, o).split('\n')[0]}</span></div>}
        </div>
      </div>
      {quick && req && (
        <div className="acts2" onClick={(e) => e.stopPropagation()}>
          <button className="btn sm ghost" onClick={decline}>거절</button>
          <button className="btn sm line" onClick={() => nav(`/o/order/${o.id}?edit=1`)}>수정 제안</button>
          <button className="btn sm ok2" onClick={approve}>주문 받기 · {man(o.est.lo)}</button>
        </div>
      )}
      {quick && nx && (
        <div className="acts2" onClick={(e) => e.stopPropagation()}><button className="btn sm ok2" onClick={nx.run}>{nx.label} →</button></div>
      )}
    </div>
  );
}
// 사장님 첫 화면 새 요청: 손님이 보낸 주문서를 종이 한 장처럼 (케이크 사진 포함) · 누르면 대화방에서 채팅
function ReqSheet({ o }) {
  const decline = () => { if (confirm('이 주문을 거절할까요?')) { act(o.id, 'o', 'decline'); toast('주문을 거절했어요'); } };
  const approve = () => { act(o.id, 'o', 'approve', { price: o.est.lo }); toast(`주문을 받았어요 · 손님에게 '주문되었습니다'를 보냈어요`); nav(`/o/order/${o.id}`); };
  return (
    <div className="reqsheet" role="button" onClick={() => nav(`/o/order/${o.id}`)}>
      <OrderPaper order={o} compact />
      <div className="acts3" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm ghost" onClick={decline}>거절</button>
        <button className="btn sm line" onClick={() => nav(`/o/order/${o.id}?edit=1`)}><Icon n="edit" size="sm" />수정 제안</button>
        <button className="btn sm ok2" onClick={approve}>주문 받기 · {man(o.est.lo)}</button>
      </div>
    </div>
  );
}
// 오늘 픽업 한 줄: [시간] 이름 · 크기 / “문구” [다음 단계]
function PickRow({ o }) {
  const st = useApp();
  const nx = nextAct(o);
  const copy = async (e) => { e.stopPropagation(); const ok = await copyText(pickupNotice(o, st.shop)); toast(ok ? '픽업 전 안내를 복사했어요. 손님 카톡에 붙여 넣어 주세요' : '복사하지 못했어요'); };
  return (
    <div className="pickrow" role="button" onClick={() => nav(`/o/order/${o.id}`)}>
      <b className="tm">{o.o.time}</b>
      <div className="grow" style={{ minWidth: 0 }}><div className="t1">{o.customer?.name ? maskName(o.customer.name) : '손님'} · {sizeOf(o.o.size).name}{o.src === 'kakao' && <span className="tag mute" style={{ marginLeft: 4 }}>카톡</span>}</div><div className="t2">{o.o.noText ? '문구 없음' : `“${o.o.text}”`}</div></div>
      {o.status !== 'done' && <button className="btn xs line" onClick={copy} aria-label="픽업 전 안내 복사"><Icon n="copy" size="sm" />안내</button>}
      {nx ? <button className="btn xs ok2" onClick={(e) => { e.stopPropagation(); nx.run(); }}>{nx.label}</button> : <StatusTag status={o.status} owner />}
    </div>
  );
}

export function OwnerHome() {
  const { st, shop, list } = useShopOrders();
  const [gi, setGi] = useState(() => Math.floor(Math.random() * 4));
  const [paste, setPaste] = useState(false);
  const [shot, setShot] = useState(null); // 주문·상담 붙여넣기에서 고른 캡처
  if (!shop) return <NoShop />;
  const t = ymd(today());
  const reqs = list.filter((o) => o.status === 'requested').sort((a, b) => a.o.date.localeCompare(b.o.date));
  const talk = list.filter((o) => o.status !== 'requested' && ACTIVE.includes(o.status) && unreadOf(o, 'o') > 0);
  const todays = list.filter((o) => o.o.date === t && SALES.includes(o.status)).sort((a, b) => a.o.time.localeCompare(b.o.time));
  const tm = ymd(addDays(today(), 1));
  const tomorrow = list.filter((o) => o.o.date === tm && LIVE.includes(o.status)).sort((a, b) => a.o.time.localeCompare(b.o.time));
  const week = list.filter((o) => ACTIVE.includes(o.status) && o.o.date > tm && o.o.date <= ymd(addDays(today(), 7))).sort((a, b) => (a.o.date + a.o.time).localeCompare(b.o.date + b.o.time));
  const ym = t.slice(0, 7);
  const monthSales = list.filter((o) => SALES.includes(o.status) && o.o.date.startsWith(ym)).reduce((a, o) => a + amount(o), 0);
  const rd = readiness(shop);
  const samples = list.some((o) => o.sample);
  // 주문 전 손님 문의 (iAKE AI가 답하지 못해 전달한 질문 포함) — 안 읽은 것 먼저, 최근 2주
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const asks = (st.asks || []).filter((a) => a.storeId === shop.id && ((a.at || '') >= since || askUnread(a, 'o') > 0))
    .sort((a, b) => (askUnread(b, 'o') > 0) - (askUnread(a, 'o') > 0) || (b.at || '').localeCompare(a.at || ''));
  return (
    <div className="screen fade">
      <div className="scroll with-tab">
        <div className="owner-top">
          <div className="sname"><Icon n="store" size="sm" /><span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shop.name}</span>
            <button className={`openpill ${shop.ops.paused ? 'off' : ''}`} onClick={() => { patchShop((s) => ({ ops: { ...s.ops, paused: !s.ops.paused } })); toast(shop.ops.paused ? '주문을 다시 받아요' : '새 주문을 잠시 멈췄어요'); }}><i />{shop.ops.paused ? '잠시 쉬는 중' : '주문 받는 중'}</button>
            <NotiBell role="o" dark />
          </div>
          <h2 className="greet" onClick={() => setGi((g) => g + 1)} title="누르면 다른 인사말">{greeting(new Date(), gi)}</h2>
          <div className="kpis">
            <button onClick={() => nav('/o/orders', { replace: true })}><small>새 요청</small><b>{reqs.length}</b></button>
            <div><small>오늘 픽업</small><b>{todays.filter((o) => o.status !== 'done').length}</b></div>
            <button onClick={() => nav('/o/sales', { replace: true })}><small>이번 달 매출</small><b>{man(monthSales)}</b></button>
          </div>
        </div>
        <div className="pad">
          {(() => {
            const oq = (st.quoteReqs || []).filter((r) => r.status !== 'chosen' && r.shops.some((q) => q.id === shop.id && q.state === 'wait'));
            return oq.length > 0 && (
              <button className="kpastebtn oq-home" onClick={() => nav('/o/quotes')}>
                <span className="ic"><img src={oq[0].src} alt="" /></span>
                <span className="grow"><b>견적 요청 {oq.length}건</b><small>손님이 AI로 만든 케이크에 견적을 기다려요</small></span>
                <Icon n="right" size="sm" />
              </button>
            );
          })()}
          <button className="kpastebtn" onClick={() => setPaste(true)}>
            <span className="ic"><Icon n="chat" /></span>
            <span className="grow"><b>주문·상담 붙여넣기</b><small>카톡 글이나 상담 캡처를 넣으면 주문서로 정리해요</small></span>
            <Icon n="right" size="sm" />
          </button>
          {samples && <div className="note row" style={{ marginBottom: 12 }}><span className="grow">예시 주문이 들어 있어요. 실제로 쓰기 전에 지워 주세요.</span><button className="btn xs line" onClick={() => { removeSampleOrders(); toast('예시 주문을 지웠어요'); }}>예시 지우기</button></div>}
          <div className="sec-t"><h3><i className="num">1</i>확인이 필요한 주문</h3><button className="more" onClick={() => nav('/o/orders', { replace: true })}>전체 ›</button></div>
          {reqs.length === 0 ? <div className="card pad small muted">새로 온 요청이 없어요.</div> : reqs.map((o) => <ReqSheet key={o.id} o={o} />)}
          {asks.length > 0 && (<>
            <div className="sec-t"><h3>손님 문의 {asks.some((a) => askUnread(a, 'o') > 0) && <span className="pink">{asks.filter((a) => askUnread(a, 'o') > 0).length}</span>}</h3><span className="more">주문 전 질문</span></div>
            <div className="card" style={{ padding: '0 14px' }}>{asks.slice(0, 6).map((a) => { const un = askUnread(a, 'o'), last = askLast(a); return (
              <button key={a.id} className="list-row" onClick={() => nav(`/o/ask/${a.id}`)}>
                <span className="tag" style={{ minWidth: 54, justifyContent: 'center' }}>{last?.fwd ? 'AI 전달' : '문의'}</span>
                <div className="grow" style={{ minWidth: 0 }}><div className="t small">{a.customer?.name ? `${maskName(a.customer.name)}님` : '손님'} ·{last ? ago(last.at) : ''}</div><div className="s" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{last ? `${last.by === 'o' ? '나: ' : ''}${last.text}` : ''}</div></div>
                {un > 0 ? <span className="tag pink">새 {un}</span> : <Icon n="right" size="sm" />}
              </button>); })}</div>
          </>)}
          {talk.length > 0 && (<><div className="sec-t"><h3><i className="num">2</i>새 소식 (자동 확정 · 손님 메시지)</h3></div>{talk.map((o) => <OCard key={o.id} o={o} quick={false} />)}</>)}
          <div className="sec-t"><h3><i className="num">{talk.length ? 3 : 2}</i>오늘 픽업 · {fmtDate(t)}</h3></div>
          {todays.length === 0 ? <div className="card pad small muted">오늘 픽업 예정이 없어요.</div> : todays.map((o) => <PickRow key={o.id} o={o} />)}
          {tomorrow.length > 0 && (<>
            <div className="sec-t"><h3>내일 픽업 · {fmtDate(tm)}</h3><span className="more">‘안내’로 픽업 전 안내 복사</span></div>
            {tomorrow.map((o) => <PickRow key={o.id} o={o} />)}
          </>)}
          {week.length > 0 && (<>
            <div className="sec-t"><h3>이번 주 일정</h3></div>
            <div className="card" style={{ padding: '0 14px' }}>{week.slice(0, 8).map((o) => (
              <button key={o.id} className="list-row" onClick={() => nav(`/o/order/${o.id}`)}>
                <span className="tag" style={{ minWidth: 54, justifyContent: 'center' }}>{relDay(o.o.date)}</span>
                <div className="grow"><div className="t small">{o.o.time} · {sizeOf(o.o.size).name} {designOf(o.o.design).name}</div><div className="s">{maskName(o.customer?.name)} · “{o.o.text}”</div></div>
                <StatusTag status={o.status} owner />
              </button>))}</div>
          </>)}
          {rd.pct < 100 && (<>
            <div className="sec-t"><h3>가게 준비도</h3></div>
            <div className="card pad">
              <div className="prog"><i style={{ width: rd.pct + '%' }} /></div>
              <div className="chips wrap" style={{ marginTop: 10 }}>{rd.items.map(([k, n, ok]) => <button key={k} className={`chip sm ${ok ? 'soft on' : ''}`} onClick={() => nav(`/o/shop/${k}`)}><Icon n={ok ? 'check' : 'plus'} /> {n}</button>)}</div>
            </div>
          </>)}
          <div className="btns" style={{ marginTop: 12 }}>
            <button className="btn line sm" onClick={() => nav(`/store/${shop.id}`)}><Icon n="eye" size="sm" />손님 화면 보기</button>
            <button className="btn sec sm" onClick={() => nav('/o/shop/share')}><Icon n="qr" size="sm" />주문 링크·QR</button>
          </div>
        </div>
      </div>
      <KakaoPaste open={paste} onClose={() => setPaste(false)} onShots={(fl) => { setPaste(false); setTimeout(() => setShot(fl), 450); }} />
      <ShotImport open={!!shot} shared={shot} onClose={() => setShot(null)} onPaste={() => { setShot(null); setTimeout(() => setPaste(true), 450); }} />
      <OwnerTabBar current="/o" />
    </div>
  );
}

export function OwnerOrders({ path = '' }) {
  const { shop, list } = useShopOrders();
  const [tab, setTab] = useState('new');
  // 사장님 알림(내일 픽업 n건 · 3시간 뒤 ○○님 픽업)을 누르면 ?day= 로 그날 주문 목록(달력)이 열린다
  const day0 = dayParam(path);
  const [view, setView] = useState(day0 ? 'cal' : 'list');
  const [month, setMonth] = useState(() => firstOf(day0 ? parseYmd(day0) : today()));
  const [selDay, setSelDay] = useState(day0 || ymd(today()));
  useEffect(() => { if (day0) { setView('cal'); setMonth(firstOf(parseYmd(day0))); setSelDay(day0); } }, [day0]);
  // 사진으로 주문 추가 (11/29 준희 추가) + 폰 '공유 → 에이크'로 받은 사진 (public/sw.js 가 잠깐 보관해 둔 것)
  const [add, setAdd] = useState(false);
  const [paste, setPaste] = useState(false);
  const [shared, setShared] = useState(null);
  useEffect(() => {
    if (!path.includes('shared=1') || !('caches' in window)) return;
    (async () => {
      try {
        const c = await caches.open('ake-share');
        const meta = await (await c.match('./__share/meta'))?.json();
        const blobs = [];
        for (let i = 0; i < (meta?.count || 0); i++) { const r = await c.match(`./__share/${i}`); if (r) blobs.push(await r.blob()); }
        await caches.delete('ake-share');
        nav('/o/orders', { replace: true });
        if (blobs.length) { setShared(blobs); setAdd(true); }
      } catch { /* 공유 사진을 못 읽으면 목록만 보여 준다 */ }
    })();
  }, [path]);
  if (!shop) return <NoShop />;
  const groups = {
    new: list.filter((o) => o.status === 'requested'),
    doing: list.filter((o) => ['change', ...LIVE].includes(o.status)),
    done: list.filter((o) => ['done', 'declined', 'canceled'].includes(o.status)),
  };
  const cur = (groups[tab] || []).slice().sort((a, b) => (tab === 'done' ? (b.o.date + b.o.time).localeCompare(a.o.date + a.o.time) : (a.o.date + a.o.time).localeCompare(b.o.date + b.o.time)));
  const first = month, startDow = first.getDay(), dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  // 12/07 달력 색: 새 요청·수정 중(주황) · 진행 중(분홍) · 완료(회색)
  const cnt = {};
  const kindOf = (s) => (['requested', 'change'].includes(s) ? 'n' : s === 'done' ? 'f' : 'g');
  list.filter((o) => !['declined', 'canceled'].includes(o.status)).forEach((o) => { const c = (cnt[o.o.date] = cnt[o.o.date] || { all: 0, n: 0, g: 0, f: 0 }); c.all++; c[kindOf(o.status)]++; });
  const dayList = list.filter((o) => o.o.date === selDay && !['declined', 'canceled'].includes(o.status)).sort((a, b) => a.o.time.localeCompare(b.o.time));
  return (
    <div className="screen fade">
      <div className="hdr big"><h1 style={{ paddingLeft: 12 }}>주문·대화</h1>
        <button className="btn xs ok addord" onClick={() => setAdd(true)}><Icon n="plus" size="sm" />주문 추가</button>
        <div style={{ width: 140, marginRight: 8 }}><Seg value={view} onChange={setView} items={[['list', '목록'], ['cal', '달력']]} /></div></div>
      {view === 'list' ? (<>
        <div className="pad gingham" style={{ paddingBottom: 6 }}><div className="seg">{[['new', `새 요청 ${groups.new.length}`], ['doing', `진행 중 ${groups.doing.length}`], ['done', '완료·취소']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div></div>
        <div className="scroll pad with-tab gingham" style={{ paddingTop: 6 }}>
          {cur.length === 0 && (
            <div className="oempty">
              <i><Icon n="box" /></i>
              <b>{tab === 'new' ? '새로 온 요청이 없어요.' : tab === 'doing' ? '진행 중인 주문이 없어요.' : '완료·취소된 주문이 없어요.'}</b>
              <span>주문 링크·QR을 인스타 프로필에 걸어 두면 손님이 바로 주문해요.</span>
              <div className="row" style={{ gap: 6, justifyContent: 'center' }}><button className="btn ok sm" onClick={() => setAdd(true)}><Icon n="plus" size="sm" />주문 캡처로 추가</button><button className="btn sec sm" onClick={() => nav('/o/shop/share')}>주문 링크·QR 보기</button></div>
            </div>
          )}
          {cur.map((o) => <OCard key={o.id} o={o} quick={tab !== 'done'} list />)}
        </div>
      </>) : (
        <div className="scroll pad with-tab gingham">
          <div className="row" style={{ marginBottom: 10 }}>
            <button className="btn xs line" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="이전 달"><Icon n="back" size="sm" /></button>
            <b className="grow center">{month.getFullYear()}년 {month.getMonth() + 1}월</b>
            <button className="btn xs line" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="다음 달"><Icon n="right" size="sm" /></button>
          </div>
          <div className="cal">
            {DOW.map((d) => <div key={d} className="h">{d}</div>)}
            {Array.from({ length: startDow }, (_, i) => <div key={'e' + i} />)}
            {Array.from({ length: dim }, (_, i) => {
              const key = ymd(new Date(first.getFullYear(), first.getMonth(), i + 1));
              const off = shop.ops.closedDays.includes(new Date(first.getFullYear(), first.getMonth(), i + 1).getDay()) || shop.ops.holidays.includes(key);
              const c = cnt[key];
              return <button key={key} className={`d ${off ? 'off' : ''} ${key === ymd(today()) ? 'today' : ''} ${key === selDay ? 'sel' : ''}`} onClick={() => setSelDay(key)}>{i + 1}{off && !c ? <small>휴무</small> : null}{c ? <span className="calbars">{c.n > 0 && <i className="n">{c.n}</i>}{c.g > 0 && <i className="g">{c.g}</i>}{c.f > 0 && <i className="f">{c.f}</i>}</span> : null}</button>;
            })}
          </div>
          <div className="callegend"><span><i className="n" />새 요청·수정 중</span><span><i className="g" />진행 중</span><span><i className="f" />완료</span></div>
          <div className="sec-t"><h3>{fmtDate(selDay)} · {dayList.length}건</h3><span className="more">하루 최대 {shop.ops.dailyMax}건</span></div>
          {dayList.length === 0 ? <div className="card pad small muted">이 날은 주문이 없어요.</div> : dayList.map((o) => <div key={o.id} className={`calitem k-${kindOf(o.status)}`}><OCard o={o} list /></div>)}
        </div>
      )}
      <ShotImport open={add} shared={shared} onClose={() => { setAdd(false); setShared(null); }} onPaste={() => { setAdd(false); setTimeout(() => setPaste(true), 450); }} />
      <KakaoPaste open={paste} onClose={() => setPaste(false)} onShots={(fl) => { setPaste(false); setShared(fl); setTimeout(() => setAdd(true), 450); }} />
      <OwnerTabBar current="/o/orders" />
    </div>
  );
}

// ───────── 매출 · 월별 장부 ─────────
// 매출: 큰 칸 2개(이달 매출 · 주문 수, 달 넘기기) + 한 달 달력(칸마다 건수·금액) → 날짜를 누르면 그날 주문이 한 줄씩
// 월별 장부: 한 줄에 한 주문 → 누르면 주문서(사진·옵션·문구와 위치·픽업·결제·변경 기록·대화 요약·받은 캡처)
//   진행 중인 주문은 [수정 제안]으로 손님에게 보내고, 픽업이 끝난 주문은 장부만 고친다
// 근무기록 탭은 뺐다. 예전에 적어 둔 기록(state.worklog)은 지우지 않고 그대로 둔다.
const inBook = (o) => SALES.includes(o.status) || (o.status === 'change' && LIVE.includes(o.changeFrom));
const monthKey = (d) => ymd(d).slice(0, 7);
const firstOf = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const dayParam = (path) => { const d = queryOf(path).get('day'); return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null; };
// 장부에서 보일 칸 (이 기기에 저장)
const COLS = [['phone', '연락처'], ['sheet', '시트'], ['size', '사이즈'], ['memo', '메모'], ['src', '들어온 곳']];
const COLS_KEY = 'dearcake:bookcols';
const COLS_DEF = { sheet: true, size: true, src: true };
const loadCols = () => { try { return { ...COLS_DEF, ...(JSON.parse(localStorage.getItem(COLS_KEY)) || {}) }; } catch { return COLS_DEF; } };

function MonthNav({ month, setMonth }) {
  return (
    <div className="row mnav">
      <button className="btn xs line" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="이전 달"><Icon n="back" size="sm" /></button>
      <b className="grow center">{month.getFullYear()}년 {month.getMonth() + 1}월</b>
      <button className="btn xs line" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="다음 달"><Icon n="right" size="sm" /></button>
    </div>
  );
}

export function Sales({ path = '' }) {
  const { st, shop, list } = useShopOrders();
  const [tab, setTab] = useState('sales');
  const [month, setMonth] = useState(() => firstOf(dayParam(path) ? parseYmd(dayParam(path)) : today()));
  // 픽업 완료에서 왔으면(?day=&hl=) 그 날짜를 열고 방금 넣은 줄을 2초 동안 강조
  const [jump, setJump] = useState(() => (dayParam(path) ? { day: dayParam(path), hl: queryOf(path).get('hl') } : null));
  const [open, setOpen] = useState(null); // 장부에서 연 주문서
  const [chg, setChg] = useState(null); // 수정 제안 보낼 주문
  const [cols, setCols] = useState(loadCols);
  useEffect(() => {
    const d = dayParam(path);
    if (d && d !== jump?.day) { setTab('sales'); setMonth(firstOf(parseYmd(d))); setJump({ day: d, hl: queryOf(path).get('hl') }); }
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const store = useMemo(() => (shop ? shopToStore(shop, 'partner') : null), [shop]);
  if (!shop) return <NoShop />;
  const book = list.filter(inBook);
  const chgOrder = chg ? st.orders.find((x) => x.id === chg) : null;
  const propose = (id) => { setOpen(null); setTimeout(() => setChg(id), 320); };
  return (
    <div className="screen fade">
      <div className="hdr big"><h1 style={{ paddingLeft: 12 }}>매출·장부</h1></div>
      <div className="pad" style={{ paddingBottom: 0 }}><Seg value={tab} onChange={setTab} items={[['sales', '매출'], ['book', '월별 장부']]} /></div>
      <div className="scroll pad with-tab gingham">
        {list.some((o) => o.sample) && <div className="note" style={{ marginBottom: 6 }}>예시 주문이 포함된 숫자예요.</div>}
        <MonthNav month={month} setMonth={setMonth} />
        {tab === 'sales'
          ? <SalesTab shop={shop} book={book} month={month} jump={jump} cols={cols} onOpen={setOpen} />
          : <BookTab shop={shop} list={list} book={book} month={month} cols={cols} setCols={setCols} onOpen={setOpen} />}
      </div>
      {open && <LedgerSheet id={open} store={store} onClose={() => setOpen(null)} onPropose={propose} />}
      {chgOrder && <Portal><ChangeSheet open order={chgOrder} role="o" store={store} onClose={() => setChg(null)} /></Portal>}
      <OwnerTabBar current="/o/sales" />
    </div>
  );
}

function SalesTab({ shop, book, month, jump, cols, onOpen }) {
  const mk = monthKey(month);
  const [pick, setPick] = useState(null);
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    if (!jump?.day) return undefined;
    setPick(jump.day); setFlash(jump.hl || null);
    const s = setTimeout(() => document.getElementById('day-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    const t = setTimeout(() => setFlash(null), 2300);
    return () => { clearTimeout(s); clearTimeout(t); };
  }, [jump]);
  const sel = pick && pick.startsWith(mk) ? pick : null; // 다른 달로 넘기면 고른 날짜는 닫힌다
  const sold = book.filter((o) => (o.o.date || '').startsWith(mk));
  const total = sold.reduce((a, o) => a + amount(o), 0);
  const byDay = {};
  sold.forEach((o) => { const d = (byDay[o.o.date] = byDay[o.o.date] || { n: 0, v: 0 }); d.n++; d.v += amount(o); });
  const dim = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(), startDow = month.getDay();
  const dayRows = sel ? sold.filter((o) => o.o.date === sel).sort((a, b) => (a.o.time || '').localeCompare(b.o.time || '')) : [];
  return (
    <>
      <div className="bigtwo">
        <div><small>{month.getMonth() + 1}월 매출</small><b>{wonKo(total)}</b></div>
        <div><small>주문</small><b>{sold.length}건</b></div>
      </div>
      <div className="scalwrap" style={{ marginTop: 10 }}>
        <div className="cal scal">
          {DOW.map((d) => <div key={d} className="h">{d}</div>)}
          {Array.from({ length: startDow }, (_, i) => <div key={'e' + i} />)}
          {Array.from({ length: dim }, (_, i) => {
            const dt = new Date(month.getFullYear(), month.getMonth(), i + 1), key = ymd(dt), x = byDay[key];
            const off = (shop.ops?.closedDays || []).includes(dt.getDay()) || (shop.ops?.holidays || []).includes(key);
            return (
              <button key={key} className={`d ${x ? 'has' : ''} ${off ? 'off' : ''} ${key === ymd(today()) ? 'today' : ''} ${key === sel ? 'sel' : ''}`} onClick={() => setPick(sel === key ? null : key)} aria-label={`${i + 1}일${x ? ` ${x.n}건 ${won(x.v)}` : ''}`}>
                <span className="dn">{i + 1}</span>
                {x ? <><small>{x.n}건</small><small className="v">{man(x.v)}</small></> : off ? <small className="offt">휴무</small> : null}
              </button>
            );
          })}
        </div>
        <div className="xs muted center" style={{ marginTop: 8 }}>날짜를 누르면 그날 주문이 한 줄씩 보여요</div>
      </div>
      {sel && (
        <div id="day-list" style={{ scrollMarginTop: 8 }}>
          <div className="sec-t"><h3>{fmtDate(sel)} · {dayRows.length}건</h3><button className="more" onClick={() => setPick(null)}>닫기</button></div>
          {dayRows.length === 0 ? <div className="card pad small muted">이 날은 주문이 없어요.</div> : (
            <div className="card lrows">{dayRows.map((o) => <LedgerRow key={o.id} o={o} cols={cols} hot={flash === o.id} onOpen={onOpen} />)}</div>
          )}
        </div>
      )}
    </>
  );
}

// 장부 한 줄: 날짜 · 이름 · 케이크(사이즈·시트) · 금액 · 입금✓ · 들어온 곳 (+ 연락처·메모)
function LedgerRow({ o, cols, hot = false, onOpen }) {
  const x = o.o;
  const cake = [cols.size && sizeOf(x.size).name, cols.sheet && (x.orderType === 'plain' ? x.pickName || '일반 케이크' : flavorName(x))].filter(Boolean).join(' · ');
  return (
    <button className={`lrow ${hot ? 'hot' : ''} ${o.status === 'done' ? 'pdone' : o.paid ? 'ppaid' : ''}`} onClick={() => onOpen(o.id)}>
      <span className="ld">{x.date ? `${parseYmd(x.date).getDate()}일` : '-'}<small>{x.time}</small></span>
      <span className="lm">
        <b><span className="nm">{o.customer?.name || '손님'}</span>{o.sample && <span className="tag mute">예시</span>}{cols.src && <SrcBadge order={o} />}</b>
        {cake && <small>{cake}</small>}
        {cols.phone && <small>{o.customer?.phone || '연락처 없음'}</small>}
        {cols.memo && x.request && <small>메모 · {x.request}</small>}
      </span>
      <span className="lp"><b>{amount(o).toLocaleString()}</b>{o.paid ? <em className="ok">입금✓</em> : o.payMethod === 'card' ? <em>카드</em> : <em className="no">입금 전</em>}</span>
    </button>
  );
}

function BookTab({ shop, list, book, month, cols, setCols, onOpen }) {
  const mk = monthKey(month);
  const [pick, setPick] = useState(false);
  const [weeksOpen, setWeeksOpen] = useState(false);
  const setCol = (k) => { const n = { ...cols, [k]: !cols[k] }; setCols(n); try { localStorage.setItem(COLS_KEY, JSON.stringify(n)); } catch { /* 저장 못 해도 이번 화면에는 적용 */ } };
  const rows = book.filter((o) => (o.o.date || '').startsWith(mk)).sort((a, b) => ((a.o.date || '') + (a.o.time || '')).localeCompare((b.o.date || '') + (b.o.time || '')));
  const canceled = list.filter((o) => ['canceled', 'declined'].includes(o.status) && (o.o.date || '').startsWith(mk));
  const total = rows.reduce((a, o) => a + amount(o), 0);
  const dim = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(), startDow = month.getDay();
  const weeks = [];
  for (let d = 1; d <= dim; d++) { const w = Math.floor((d + startDow - 1) / 7); weeks[w] = weeks[w] || { n: 0, v: 0, from: d, to: d }; weeks[w].to = d; }
  rows.forEach((o) => { const w = Math.floor((parseYmd(o.o.date).getDate() + startDow - 1) / 7); weeks[w].n++; weeks[w].v += amount(o); });
  const wMax = Math.max(1, ...weeks.map((w) => w.v));
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="grow small"><b>{rows.length}건</b> · {won(total)}</span>
        <button className={`btn xs ${pick ? 'ok' : 'line'}`} onClick={() => setPick(!pick)} aria-expanded={pick}><Icon n="filter" size="sm" />보일 칸 고르기</button>
      </div>
      {pick && (
        <div className="colpick fadeup">
          <div className="chips wrap">{COLS.map(([k, nm]) => <button key={k} className={`chip sm ${cols[k] ? 'on' : ''}`} onClick={() => setCol(k)} aria-pressed={!!cols[k]}>{cols[k] && <Icon n="check" size="sm" />}{nm}</button>)}</div>
          <div className="xs muted" style={{ marginTop: 6 }}>고른 칸은 이 폰에 저장돼요.</div>
        </div>
      )}
      {rows.length === 0 ? <div className="card pad small muted">이 달 주문이 없어요.</div> : (
        <div className="card lrows">
          {rows.map((o) => <LedgerRow key={o.id} o={o} cols={cols} onOpen={onOpen} />)}
          <div className="lsum"><span>합계 {rows.length}건</span><b>{won(total)}</b></div>
        </div>
      )}
      {canceled.length > 0 && <div className="xs muted" style={{ marginTop: 6 }}>취소·거절 {canceled.length}건은 장부에서 뺐어요.</div>}
      <div className="xs muted" style={{ marginTop: 6 }}>줄을 누르면 주문서가 열려요. 날짜·시간·옵션·금액을 고칠 수 있어요.</div>
      <button className="morebtn" onClick={() => setWeeksOpen(!weeksOpen)} aria-expanded={weeksOpen}><span className="grow"><b>주차별 합계 보기</b></span><Icon n={weeksOpen ? 'down' : 'right'} size="sm" /></button>
      {weeksOpen && (
        <div className="card pad fadeup" style={{ marginTop: 8 }}>
          {weeks.map((w, i) => <div key={i} className="hbar"><span>{i + 1}주 <small className="muted">{w.from}~{w.to}일</small></span><i><b style={{ width: `${(w.v / wMax) * 100}%` }} /></i><em>{w.n}건 · {man(w.v)}</em></div>)}
        </div>
      )}
      <button className="btn line block" style={{ marginTop: 10 }} disabled={!rows.length} onClick={() => { downloadText(`${shop.name}_장부_${mk}.csv`, ordersCSV(rows, { avg: true })); toast('엑셀(CSV)로 저장했어요'); }}><Icon n="download" size="sm" />엑셀로 저장</button>
    </>
  );
}

// 장부에서 연 주문서: 다 보이고 · 픽업 끝난 주문은 여기서 장부만 고친다 / 진행 중이면 수정 제안으로
function LedgerSheet({ id, store, onClose, onPropose }) {
  const st = useApp();
  const o = st.orders.find((x) => x.id === id);
  const [edit, setEdit] = useState(false);
  const [p, setP] = useState({});
  const [price, setPrice] = useState(null);
  if (!o) return null;
  const done = o.status === 'done';
  const live = LIVE.includes(o.status) || o.status === 'change';
  const cur = { ...o.o, ...p };
  const plain = cur.orderType === 'plain';
  const sizes = sizesOf(store, SIZES);
  const flavors = flavorsOf(store, store?.styles?.includes('rice') && !store?.styles?.includes('lettering'));
  const addons = addonsOf(store);
  const set = (q) => setP((x) => ({ ...x, ...q }));
  const stop = () => { setEdit(false); setP({}); setPrice(null); };
  const save = () => {
    const changes = changeList(o.o, p);
    const pr = price ?? amount(o);
    if (pr !== amount(o)) changes.push({ k: '금액', from: won(amount(o)), to: won(pr) });
    if (!changes.length) { toast('바꾼 칸이 없어요'); return; }
    const ev = mkEvent('ledit', 'o', { patch: p, price: pr !== amount(o) ? pr : null, changes });
    setState((s) => ({ ...s, orders: s.orders.map((x) => (x.id === o.id ? applyEvent(x, ev) : x)) }));
    stop(); toast('장부를 고쳤어요');
  };
  const talk = (o.ev || []).filter((e) => e.t === 'msg' && e.text).slice(-4);
  const footer = edit ? (
    <div className="btns"><button className="btn line" onClick={stop}>그만두기</button><button className="btn ok" style={{ flex: 2 }} onClick={save}>장부 고치기</button></div>
  ) : (
    <div className="btns">
      <button className="btn line" onClick={() => { onClose(); navAfterSheet(`/o/order/${o.id}`, { replace: false }); }}><Icon n="chat" size="sm" />대화방</button>
      {done && <button className="btn ok" style={{ flex: 2 }} onClick={() => setEdit(true)}><Icon n="edit" size="sm" />장부 고치기</button>}
      {live && <button className="btn ok" style={{ flex: 2 }} onClick={() => onPropose(o.id)}><Icon n="edit" size="sm" />고쳐서 수정 제안</button>}
    </div>
  );
  return (
    <Portal><Sheet open onClose={onClose} title={`${o.customer?.name || '손님'}님 주문서`} footer={footer}>
      {!edit ? (<>
        <OrderPaper order={o} zoom />
        <div className="pp-log" style={{ marginTop: 10 }}>
          <b>대화 요약</b>
          {talk.length ? talk.map((e) => <div key={e.id}><span>{e.by === 'o' ? '사장님' : '손님'} · {e.text.length > 44 ? `${e.text.slice(0, 44)}…` : e.text}</span><small>{mdhm(e.at)}</small></div>)
            : <div><span className="muted">{o.src === 'photo' ? '받은 캡처는 주문서 위쪽에 있어요.' : o.src === 'kakao' ? '카톡으로 받은 주문이에요.' : '주고받은 메시지가 없어요.'}</span></div>}
        </div>
        {live && <div className="xs muted" style={{ marginTop: 8 }}>진행 중인 주문이라 고친 내용은 수정 제안으로 손님에게 가요.</div>}
      </>) : (
        <div className="ledit">
          <div className="note" style={{ marginBottom: 4 }}>픽업이 끝난 주문이라 손님에게 보내지 않고 장부만 고쳐요.</div>
          <div className="lbl">금액</div>
          <div className="pricerow" style={{ border: 0, padding: 0 }}><PriceInput value={price ?? amount(o)} onChange={(v) => setPrice(v ?? 0)} /></div>
          <div className="lbl">픽업 날짜 · 시간</div>
          <div className="row"><input type="date" className="inp grow" value={cur.date || ''} onChange={(e) => set({ date: e.target.value })} /><input type="time" className="inp" style={{ width: 148, flex: 'none' }} value={cur.time || ''} onChange={(e) => set({ time: e.target.value })} /></div>
          {sizes.length > 0 && <><div className="lbl">사이즈</div><div className="chips wrap">{sizes.map((z) => <button key={z.id} className={`chip sm ${cur.size === z.id ? 'on' : ''}`} onClick={() => set({ size: z.id })}>{z.name}</button>)}</div></>}
          {!plain && <><div className="lbl">맛</div><div className="chips wrap">{flavors.map((fl) => <button key={fl.id} className={`chip sm ${cur.flavor === fl.id ? 'on' : ''}`} onClick={() => set({ flavor: fl.id, flavorName: fl.custom ? fl.name : undefined })}>{fl.name}</button>)}</div></>}
          {!plain && addons.length > 0 && <><div className="lbl">추가 옵션</div><div className="chips wrap">{addons.map((a) => <button key={a.id} className={`chip sm ${(cur.addons || []).includes(a.id) ? 'on' : ''}`} onClick={() => { const l = cur.addons || []; set({ addons: l.includes(a.id) ? l.filter((y) => y !== a.id) : [...l, a.id] }); }}>{a.name}</button>)}</div></>}
          <div className="lbl">메모</div>
          <textarea className="inp" value={cur.request || ''} onChange={(e) => set({ request: e.target.value })} maxLength={200} placeholder="예) 현금으로 받음" />
        </div>
      )}
    </Sheet></Portal>
  );
}
