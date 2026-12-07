// 12/07 사장님 요금 안내 (수익 모델): ① 구독(처음 3개월 무료 · 한 가지 요금 · 월간/연간 할인) ② 광고(준비 중) ③ 수수료(생각 중)
// 결제는 아직 연결하지 않는다 — 화면은 안내와 체험 기간 표시만 한다.
// 12/07 (UI 수정1): 요금은 보류 — 내 가게 화면 버튼은 빼고, 설정 › '요금 안내 (예시)'에서만 예시로 보여 준다. 가게가 없어도 볼 수 있다.
import { useEffect, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { OwnerTabBar } from '../../components/TabBar.jsx';
import { Header, Seg, toast } from '../../components/ui.jsx';
import { useApp, patchShop } from '../../lib/state.js';
import { won, ymd, today, addDays, parseYmd, fmtDate } from '../../lib/util.js';

export const PLAN = { month: 19900, year: 199000, freeDays: 90 };
const FEATURES = ['주문서 자동 정리 · 예상 가격 자동 계산', '수정 요청을 AI로 주문서에 반영', '카톡 주문·견적 붙여넣기로 바로 등록', '달력 · 매출 장부 · 엑셀 내보내기', '지도 · 피드에 가게 노출', '견적 요청 받기 · 손님과 대화'];

// 무료 체험 남은 날 (가게를 처음 등록한 날부터 90일)
export function trialOf(shop) {
  const start = shop?.planStart ? parseYmd(shop.planStart) : today();
  const end = addDays(start, PLAN.freeDays);
  const left = Math.max(0, Math.ceil((end - today()) / 864e5));
  return { start, end, left };
}

export default function Plan() {
  const st = useApp();
  const shop = st.shop;
  const [cycle, setCycle] = useState('year');
  useEffect(() => { if (shop && !shop.planStart) patchShop({ planStart: ymd(today()) }); }, [shop?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const owner = st.role === 'owner';
  const t = trialOf(shop);
  const perMonth = cycle === 'year' ? Math.round(PLAN.year / 12 / 10) * 10 : PLAN.month;
  const save = PLAN.month * 12 - PLAN.year;
  return (
    <div className="screen fade">
      <Header title="요금 안내 (예시)" fallback="/settings" />
      <div className={`scroll pad plan ${owner ? 'with-tab' : ''}`}>
        <div className="note pl-ex"><b>예시 화면이에요.</b> 요금은 아직 정하지 않았어요. 실제로 돈이 나가거나 결제되지 않아요.</div>
        <div className="pl-hero">
          <span className="pl-badge">무료 체험 중</span>
          <b>처음 3개월은 무료예요</b>
          <p>{fmtDate(ymd(t.end))}까지 · <strong>{t.left}일</strong> 남았어요</p>
          <div className="pl-bar"><i style={{ width: `${Math.min(100, ((PLAN.freeDays - t.left) / PLAN.freeDays) * 100)}%` }} /></div>
        </div>

        <div className="sec-t"><h3><i className="num">1</i>구독 · 요금은 하나</h3></div>
        <div className="card pad pl-plan">
          <Seg value={cycle} onChange={setCycle} items={[['month', '월마다'], ['year', '1년 한 번에']]} />
          <div className="pl-price">
            <b>{won(cycle === 'year' ? PLAN.year : PLAN.month)}</b><span>{cycle === 'year' ? ' / 1년' : ' / 1달'}</span>
          </div>
          <div className="pl-sub">{cycle === 'year' ? <>한 달에 {won(perMonth)}꼴 · <b className="pink">{won(save)} 아껴요 (2달 무료)</b></> : '언제든 그만둘 수 있어요 · 1년으로 내면 2달이 무료'}</div>
          <ul className="pl-feat">{FEATURES.map((f) => <li key={f}><Icon n="check" size="sm" />{f}</li>)}</ul>
          <button className="btn ok block" onClick={() => toast('결제는 아직 연결 전이에요. 무료 체험이 끝나기 7일 전에 알려 드려요', 3500)}>무료 체험 계속하기</button>
          <div className="xs muted center" style={{ marginTop: 6 }}>지금은 결제가 연결되어 있지 않아요. 체험이 끝나도 자동으로 돈이 나가지 않아요.</div>
        </div>

        <div className="sec-t"><h3><i className="num">2</i>광고 <span className="tag mute">준비 중</span></h3></div>
        <div className="card pad pl-idea">
          <b>우리 동네 맨 위에 보이기</b>
          <p>지도 아래 가게 목록과 피드 맨 위에 ‘추천’ 표시와 함께 보여요. 동네(동) 단위로 한 번에 최대 3곳만.</p>
          <div className="pl-rows"><div><span>1주</span><b>{won(9900)}</b></div><div><span>4주</span><b>{won(29900)}</b></div></div>
          <p className="xs muted">광고 가게도 별점·가격은 그대로 보여 주고, ‘광고’라고 꼭 표시해요.</p>
        </div>

        <div className="sec-t"><h3><i className="num">3</i>수수료 <span className="tag mute">생각 중</span></h3></div>
        <div className="card pad pl-idea">
          <b>앱 안 결제를 붙이면 이렇게 받을 생각이에요</b>
          <div className="pl-opt"><span className="k">안 1</span><div><b>구독 사장님은 수수료 0%</b><small>구독하지 않는 가게만 앱 결제 1건마다 3%</small></div></div>
          <div className="pl-opt"><span className="k">안 2</span><div><b>선물 주문만 수수료</b><small>다른 사람에게 보내는 선물 주문(선물 카드 포함)만 건당 1,000원</small></div></div>
          <div className="pl-opt"><span className="k">안 3</span><div><b>손님에게는 받지 않기</b><small>손님 쪽 수수료·배달비 없이, 가게가 정한 가격 그대로</small></div></div>
          <p className="xs muted">계좌 이체·현장 카드 결제에는 수수료가 없어요. 결제는 아직 연결하지 않았어요.</p>
        </div>
        <div className="xs muted center" style={{ margin: '14px 0 4px' }}>비슷한 서비스 요금: 월 5,000~55,000원 (시장 데이터 기준)</div>
      </div>
      {owner && <OwnerTabBar current="/o/shop" />}
    </div>
  );
}
