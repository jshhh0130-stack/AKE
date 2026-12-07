// 고객용 튜토리얼 · 건너뛰기 가능
//  main(4단계): 앱을 열 때마다(새로고침 포함) 지도에 처음 들어오면 한 번 — 지도 화면 → 아래 가게 정보 → 내 위치 → AI 찾기 (다른 화면으로 넘어가지 않음)
//  12/06: 'AI 찾기'·'AI 만들기'에 처음 들어갈 때 뜨던 안내(ai 5단계)는 지웠다. 예전 안내가 남긴 예시 주문·예시 사진은 열 때 지운다.
// App 에서 휴대폰 화면 전체 위에 띄운다 (화면을 옮겨도 사라지지 않게).
import { useEffect, useState } from 'react';
import Coach from './Coach.jsx';
import { nav } from '../lib/router.js';
import { setState, getState } from '../lib/state.js';
import { CAKE_ICON } from '../lib/pinIcon.js';

let listeners = [];
export function startTour(kind = 'main') { listeners.forEach((f) => f(kind)); }

// 지도 화면의 'AI 찾기' 창 열고 닫기 (Home.jsx 가 듣는다)
const findSheet = (open) => window.dispatchEvent(new CustomEvent('ake-find', { detail: open }));
const here = () => location.hash.replace(/^#/, '').split('?')[0];
// 튜토리얼 화면은 뒤로가기 기록에 쌓지 않는다 (끝나고 뒤로가기를 눌러도 예시 화면이 안 나오게)
const goto = (p, full = p) => { if (here() !== p) { nav(full, { replace: true }); return 80; } return 0; }; // 화면이 그려질 만큼만 기다린다
// 단계 안에서 잠시 뒤에 할 일 — 중간에 건너뛰면 모두 취소한다 (끝난 뒤에 다른 화면으로 튀지 않게)
let timers = [];
const clearLater = () => { timers.forEach(clearTimeout); timers = []; };

// 예전 AI 안내가 남긴 예시(주문 · 만든 사진)를 지운다
function cleanup() {
  setState((s) => ({ ...s, orders: s.orders.filter((x) => x.id !== 'TOUR-DEMO' && !x.tour), aiDraft: s.aiDraft?.tour ? null : s.aiDraft }));
}

// 지도 영역 (위 검색줄 아래 ~ 아래 가게 목록 위)
const mapRect = () => {
  const top = document.querySelector('.maphome .mtop')?.getBoundingClientRect();
  const sh = document.querySelector('.maphome .bsheet')?.getBoundingClientRect();
  const ph = document.querySelector('.phone')?.getBoundingClientRect();
  if (!top || !sh || !ph || sh.top - top.bottom < 80) return null;
  return { left: ph.left + 8, top: top.bottom + 6, width: ph.width - 16, height: sh.top - top.bottom - 16 };
};
const STAMP_SVG = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h16M5.5 20v-6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6M12 12V8.6" /></svg>;
const LEGEND = (
  <span className="lgx">
    <span><span className="pinx"><i dangerouslySetInnerHTML={{ __html: CAKE_ICON }} />3.8만~</span>케이크 가게</span>
    <span><span className="pinx"><span className="stampx">{STAMP_SVG}</span><i dangerouslySetInnerHTML={{ __html: CAKE_ICON }} />4.2만~</span>iAKE 입점</span>
  </span>
);
// 1차: 지도 화면만 (안으로 들어가지 않는다)
const MAIN = [
  { n: 1, rect: mapRect, radius: 20, title: '내 주변 케이크 지도', body: <>핀에는 1호 가격이 보여요. <b>케이크 그림</b>은 케이크 가게, <b>도장</b>이 찍힌 곳은 iAKE에 입점해 앱으로 바로 주문돼요.{LEGEND}</>,
    enter: () => { findSheet(false); return goto('/c'); } },
  { n: 2, sel: '.bsheet', pad: 0, radius: 24, title: '가게 정보는 아래에서', body: '사진 · 가격 · 거리를 한눈에 보고, 누르면 가게 화면으로 가요. 위로 올리면 더 많이 보여요.',
    enter: () => goto('/c') },
  { n: 3, sel: '.mchip.loc', pad: 4, radius: 18, title: '내 위치로 주변 가게 찾기', body: '여기를 누르면 내 위치(위치 허용)나 동네를 골라, 주변 케이크 가게를 다시 찾아요.',
    enter: () => goto('/c') },
  { n: 4, sel: '[data-coach="find"]', pad: 4, title: 'AI 찾기', body: 'AI 만들기 화면에서 말이나 사진으로 가게를 찾고, 카테고리를 골라 AI로 케이크 이미지도 만들어요.', doneLabel: '시작하기',
    enter: () => goto('/c') },
];

export default function Tour() {
  const [kind, setKind] = useState(null); // null | 'main'
  useEffect(() => { const f = (v) => { clearLater(); setKind(v === 'main' ? v : null); }; listeners.push(f); return () => { listeners = listeners.filter((x) => x !== f); }; }, []);
  // 튜토리얼 도중 앱을 닫았으면 남은 예시를 지운다
  useEffect(() => { const st = getState(); if (st.aiDraft?.tour || st.orders.some((x) => x.tour)) setState((s) => ({ ...s, orders: s.orders.filter((x) => !x.tour), aiDraft: s.aiDraft?.tour ? null : s.aiDraft })); }, []);
  useEffect(() => { document.body.classList.toggle('touring', !!kind); }, [kind]);
  // 1차(지도) 안내 중에 다른 화면으로 가면 안내를 닫는다
  useEffect(() => { if (kind !== 'main') return undefined; const f = () => { if (here() !== '/c') { clearLater(); setKind(null); setState({ seenTour: true, seenGuide: true }); } }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, [kind]);
  if (!kind) return null;
  // 끝(건너뛰기 포함): 먼저 지도 첫 화면으로 바로 옮기고, 화면이 바뀐 다음에 안내를 닫고 예시를 지운다 (주문 화면이 잠깐 보이지 않게)
  const done = () => {
    clearLater();
    setState({ seenTour: true, seenGuide: true });
    findSheet(false);
    const away = here() !== '/c';
    if (away) nav('/c', { replace: true });
    setTimeout(() => { setKind(null); cleanup(); }, away ? 150 : 0);
  };
  return <Coach key={kind} steps={MAIN} strict block onDone={done} />;
}
