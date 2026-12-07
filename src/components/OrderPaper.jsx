// 종이 주문서: 손님이 보낸 주문을 한 장의 종이처럼 한눈에 (사장님 첫 화면 · 주문 대화방)
// · 손님이 문구를 한 글자씩 확인했으면 문구 옆에 '손님 확인' 도장 + 확인 시각
// · 손님이 주문을 고쳤으면 아래에 '변경 기록' (예: 문구 Happy Birthday → HBD 지수 · 11/25 14:02)
// · zoom: 크게 보기 — 모든 칸 + 문구 한 글자씩 + 금액 내역
import OrderThumb from './OrderThumb.jsx';
import SrcBadge from './SrcBadge.jsx';
import { textPosLine, ADDONS } from '../lib/shopMenu.js';
import { PAY_NAME } from '../lib/orders.js';
import { sizeOf, designOf, creamOf, fontOf, textColorOf, optName, SHAPES } from '../data/catalog.js';
import { flavorName, decoList } from '../lib/ordertext.js';
import { range, won, mdDate, maskName, maskPhone, ago } from '../lib/util.js';

const p2 = (n) => String(n).padStart(2, '0');
export const mdhm = (at) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

// 수정 제안에서 바뀐 칸만 색으로 (changes = changeList 결과)
const ROW_OF = { 문구: '레터링', '문구 위치': '레터링', '판 문구': '판 문구', 픽업: '픽업', 크기: '케이크', 맛: '케이크', 크림: '크림', '추가 옵션': '추가 옵션', 메모: '요청사항', 디자인: '디자인', '글씨 색': '글씨', 글씨체: '글씨' };
export default function OrderPaper({ order, compact = false, zoom = false, sumLabel = null, changes = null, priceChanged = false }) {
  const hot = new Set((changes || []).map((c) => ROW_OF[c.k]).filter(Boolean));
  const x = order.o;
  const ai = x.pickName === 'AI로 만든 케이크';
  const deco = decoList(x);
  const full = !compact || zoom;
  const ok = x.textOk && !x.noText;
  const lettering = x.noText ? '문구 없음' : (
    <>
      <span>“{x.text}”</span>
      {textPosLine(x) && textPosLine(x) !== '윗면' && <em className="tpos">{textPosLine(x)}</em>}
      {ok && <span className="okstamp" title="손님이 한 글자씩 확인했어요"><i>손님 확인</i><small>{mdhm(x.textOk)}</small></span>}
    </>
  );
  const rows = [
    ['디자인', `${x.orderType === 'plain' ? '일반 케이크 · ' : x.orderType === 'lettering' ? '레터링 주문 · ' : ''}${x.pickName || (order.imgs?.ref ? '손님이 올린 사진' : designOf(x.design).name)}`],
    ['케이크', `${zoom ? optName(SHAPES, x.shape) + ' · ' : ''}${sizeOf(x.size).name}(${sizeOf(x.size).cm}cm) · ${flavorName(x)}`],
    full && ['크림', creamOf(x.cream).name],
    x.orderType !== 'plain' && ['레터링', lettering],
    zoom && !x.noText && x.text && ['한 글자씩', [...x.text].map((c) => (c === ' ' ? '␣' : c)).join(' ')],
    full && !x.noText && ['글씨', `${fontOf(x.font).name}체 · ${textColorOf(x.textColor).name}`],
    full && deco.length > 0 && ['장식·추가', deco.join(', ')],
    (x.addons || []).length > 0 && ['추가 옵션', x.addons.map((id) => ADDONS.find((a) => a.id === id)?.name || (order.est?.lines || []).find((l) => l.id === id)?.label || id).join(', ')],
    x.slices > 0 && ['조각 케이크', `${x.slices}조각 추가`],
    x.plateText && ['판 문구', `“${x.plateText}”`],
    ['픽업', x.date ? `${mdDate(x.date)} ${x.time || ''}` : '날짜 미정'],
    order.payMethod && ['결제 방법', `${PAY_NAME[order.payMethod] || order.payMethod}${order.paid ? ' · 입금 확인' : ''}`],
    x.request && ['요청사항', x.request],
    x.allergy && ['알레르기', x.allergy],
    full && ['주문하는 분', `${zoom ? order.customer?.name || '' : maskName(order.customer?.name)}${order.customer?.phone ? ` · ${zoom ? order.customer.phone : maskPhone(order.customer.phone)}` : ''}`],
    (zoom || order.src === 'photo' || order.src === 'kakao' || order.via) && ['받은 곳', <span className="viarow"><SrcBadge order={order} />{order.src === 'photo' ? `캡처 ${order.shots?.length || 0}장` : order.src === 'kakao' ? '글 붙여넣기' : ''}{order.paid ? ' · 입금 완료' : ''}</span>],
  ].filter(Boolean);
  // 변경 기록 (손님이 주문을 고친 것)
  // 손님이 고친 것(revise) + 사장님이 수정 제안한 것(change, '사장님' 표시)
  // 장부 고치기(ledit)는 '장부' 표시
  const log = (order.ev || []).filter((e) => e.t === 'revise' || e.t === 'change' || e.t === 'ledit').flatMap((e) => {
    const who = e.t === 'change' ? (e.by === 'c' ? '손님 ' : '사장님 ') : e.t === 'ledit' ? '장부 ' : '';
    if (e.changes?.length) return e.changes.map((c, i) => ({ id: e.id + i, at: e.at, k: who + c.k, from: c.from, to: c.to }));
    return e.t === 'revise' && e.summary ? [{ id: e.id, at: e.at, k: '', from: '', to: e.summary }] : [];
  });
  const lines = zoom ? (order.est?.lines || []).filter((l) => l.lo) : [];
  return (
    <div className={`paper ${compact && !zoom ? 'compact' : ''} ${zoom ? 'zoom' : ''}`}>
      <div className="pp-head">
        <span className="pp-t">주문서</span>
        <span className="grow" />
        <small>{order.sample ? '예시 · ' : ''}{order.src === 'kakao' ? '카톡 주문 · ' : order.src === 'photo' ? '캡처로 추가 · ' : ''}{ago(order.createdAt)} {order.src === 'kakao' || order.src === 'photo' ? '입력' : '도착'}</small>
      </div>
      <div className="pp-who"><b>{order.customer?.name ? `${zoom ? order.customer.name : maskName(order.customer.name)}님` : '손님'}</b><small>No. {order.id}</small></div>
      <div className="pp-img"><OrderThumb order={order} />{ai && <span className="ai">AI로 만든 케이크</span>}</div>
      <div className="pp-rows">{rows.map(([k, v]) => <div key={k} className={`pp-row ${k === '알레르기' ? 'warn' : ''} ${hot.has(k) ? 'chg' : ''}`}><span>{k}</span><b>{v}</b></div>)}</div>
      {lines.length > 0 && <div className="pp-lines">{lines.map((l, i) => <div key={i}><span>{l.label}</span><span>{range(l.lo, l.hi)}</span></div>)}</div>}
      <div className={`pp-sum ${priceChanged ? 'chg' : ''}`}>
        <span>{sumLabel || (order.finalPrice != null ? '확정 금액' : '예상가')}</span>
        <b>{order.finalPrice != null ? won(order.finalPrice) : range(order.est?.lo, order.est?.hi)}</b>
      </div>
      {order.shotChecks?.length > 0 && <div className="pp-log"><b>다시 확인할 것</b>{order.shotChecks.map((c, i) => <div key={i}><span>{c}</span></div>)}</div>}
      {full && order.shots?.length > 0 && <div className="pp-shots">{order.shots.map((s, i) => <button key={i} type="button" onClick={async (e) => { e.stopPropagation(); const b = await (await fetch(s)).blob(); window.open(URL.createObjectURL(b), '_blank'); }}><img loading="lazy" decoding="async" src={s} alt={`받은 캡처 ${i + 1}`} /></button>)}</div>}
      {log.length > 0 && (
        <div className="pp-log">
          <b>변경 기록</b>
          {log.map((c) => <div key={c.id}><span>{c.k && <em>{c.k}</em>}{c.from ? <>{c.from} <i>→</i> </> : null}<strong>{c.to}</strong></span><small>{mdhm(c.at)}</small></div>)}
        </div>
      )}
    </div>
  );
}
