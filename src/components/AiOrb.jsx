// AI가 생각하는 동안 보여 주는 점 구슬 — thinking-orbs (MIT · Jakub Antalik · https://github.com/Jakubantalik/thinking-orbs)
// 쓰는 상태: searching 찾기·보기 · composing 글 쓰기 · solving 계산·나누기 · shaping 그리기 · working 만들기
//            connecting 연결 확인 · listening 답 기다리기 · breathing 줄 서서 기다리기 · weaving (안 씀)
// 색은 지금 화면 대표색(--pri: 손님 로즈 · 사장님 초록)으로 물들인다. 진한 버튼 안에서는 dark(흰 점)로.
import { useLayoutEffect, useRef, useState } from 'react';
import { ThinkingOrb } from 'thinking-orbs';

const FALLBACK = '#C23A55';
// 구슬 크기는 20·32·64 세 가지만 된다 (다른 숫자를 넣으면 화면 전체가 멈춤) → 가장 가까운 크기로 맞춘다
const ORB_SIZES = [20, 32, 64];
const orbSize = (n) => ORB_SIZES.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), 20);
const ORB_STATES = ['working', 'searching', 'solving', 'listening', 'connecting', 'weaving', 'composing', 'breathing', 'shaping'];
export function AiOrb({ state: rawState = 'working', size: rawSize = 20, label, dark = false, color, className = '', style }) {
  const size = orbSize(Number(rawSize) || 20);
  const state = ORB_STATES.includes(rawState) ? rawState : 'working';
  const ref = useRef(null);
  const [pri, setPri] = useState(null);
  // 화면이 바뀐 뒤(.phone 의 th-c / th-o 가 정해진 뒤) 대표색을 읽는다
  useLayoutEffect(() => {
    if (color) return;
    const ph = ref.current?.closest('.phone') || document.querySelector('.phone');
    setPri((ph && getComputedStyle(ph).getPropertyValue('--pri').trim()) || FALLBACK);
  }, [color]);
  const ink = color || pri;
  return (
    <span ref={ref} className={`aiorb ${className}`} style={{ width: size, height: size, ...style }}>
      {ink && <ThinkingOrb state={state} size={size} theme={dark ? 'dark' : 'light'} color={ink} aria-label={label} />}
    </span>
  );
}

// 가운데에 큰 구슬 + 글 (기다리는 칸)
export function OrbWait({ state = 'searching', text, sub, size = 64 }) {
  return (
    <div className="orbwait" role="status" aria-live="polite">
      <AiOrb state={state} size={size} label={text} />
      <b>{text}</b>
      {sub && <span>{sub}</span>}
    </div>
  );
}
