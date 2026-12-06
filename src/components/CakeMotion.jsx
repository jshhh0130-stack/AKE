// 케이크가 만들어지는 모션 — AI 케이크 사진을 기다리는 동안, 토스 심사 화면처럼 할 일 목록이 하나씩 체크된다
// (12/04 준희 선택: 세 가지 중 '단계'. 쌓기 · 채우기 버전은 지움)
// + 견적 요청을 보내는 모션: 가운데 내 케이크에서 비슷한 가게들로 요청서가 퍼져 나간다
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { AiOrb } from './AiOrb.jsx';

const FROST = ['#F7B9C5', '#FBD3DB', '#EE9AAC'];

const clean = (s) => String(s || '').replace(/…$/, '');

// 2.5D 케이크 한 층: 옆면 + 윗면 타원
const Band = ({ y, h, side, top }) => (<><path d={`M44 ${y}v${h}a76 14 0 0 0 152 0v-${h}Z`} fill={side} /><ellipse cx="120" cy={y} rx="76" ry="14" fill={top} /></>);
const DRIPS = [[58, 130, 9], [80, 135, 15], [104, 138, 8], [130, 138, 17], [156, 135, 10], [180, 129, 13]];
const BERRY = 'M0-9C7-9 10-3 8 3C6 8 2 11 0 12C-2 11-6 8-8 3C-10-3-7-9 0-9Z';
const STAR = 'M0-8C1 -2 2-1 8 0C2 1 1 2 0 8C-1 2-2 1-8 0C-2-1-1-2 0-8Z';

function CakeSVG({ c = FROST, className = '' }) {
  return (
    <svg viewBox="0 0 240 240" className={`cm-svg ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id="cmsp" x1="0" x2="1"><stop offset="0" stopColor="#EFC48D" /><stop offset=".45" stopColor="#F8DDB2" /><stop offset="1" stopColor="#E7B57A" /></linearGradient>
      </defs>
      <g className="cake">
        <ellipse className="p sh" cx="120" cy="200" rx="84" ry="9" fill="rgba(60,30,40,.10)" />
        <g className="p plate"><ellipse cx="120" cy="190" rx="96" ry="17" fill="#fff" stroke="#EFE4E7" strokeWidth="1.5" /><ellipse cx="120" cy="188" rx="80" ry="11" fill="#FBF6F7" /></g>
        <g className="p l1"><Band y={158} h={24} side="url(#cmsp)" top="#F8DEB5" /></g>
        <g className="p c1"><Band y={150} h={8} side="#FFF7F0" top="#FFFBF7" /></g>
        <g className="p l2"><Band y={127} h={23} side="url(#cmsp)" top="#F8DEB5" /></g>
        <g className="p fr"><Band y={113} h={14} side={c[0]} top={c[1]} /><ellipse cx="98" cy="108" rx="26" ry="4" fill="#fff" opacity=".45" /></g>
        {DRIPS.map(([x, y, h], i) => <path key={i} className={`p dr d${i}`} d={`M${x - 6} ${y - 6}v${h}a6 6 0 0 0 12 0v-${h}Z`} fill={c[0]} />)}
        {[[90, 108], [120, 102], [150, 108]].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <g className={`p sb b${i}`}><path d={BERRY} fill="#E4475E" /><path d="M-3-1h.1M3 1h.1M0 5h.1M-4 5h.1M4-4h.1" stroke="#FFE6A8" strokeWidth="1.6" strokeLinecap="round" /><path d="M-6-9 0-6 6-9 3-12 0-10-3-12Z" fill="#5FA35A" /></g>
          </g>
        ))}
        <g className="p cd"><rect x="116" y="62" width="8" height="38" rx="3" fill="#fff" stroke="#F0C4CF" /><path d="M116 70l8-4M116 79l8-4M116 88l8-4M116 97l8-4" stroke={c[2]} strokeWidth="2.4" /></g>
        <g className="fl"><path d="M120 44c5 6 7 10 7 13a7 7 0 0 1-14 0c0-3 2-7 7-13Z" fill="#FFB547" /><path d="M120 51c2 3 3 5 3 6a3 3 0 0 1-6 0c0-1 1-3 3-6Z" fill="#FFE68A" /></g>
      </g>
      {[[38, 74, 1], [204, 62, 0.8], [212, 140, 0.65], [26, 150, 0.7], [178, 26, 0.55]].map(([x, y, s], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${s})`}><path className={`sp s${i}`} d={STAR} fill={i % 2 ? '#F4A2AE' : '#FFC85C'} /></g>
      ))}
    </svg>
  );
}

// C 단계 — 할 일이 하나씩 체크된다
const STEPS_C = ['원하는 내용 정리하기', '시트와 크림 고르기', '레터링·그림 그리기', '장식 올리기', '사진으로 담기'];
const AT_C = [0.7, 2.4, 5.2, 9];
function MotionC({ done, status }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (done) { setI(STEPS_C.length); return undefined; }
    const ts = AT_C.map((s, k) => setTimeout(() => setI((x) => Math.max(x, k + 1)), s * 1000));
    return () => ts.forEach(clearTimeout);
  }, [done]);
  return (
    <div className="cm-c">
      <ol className="cm-steps">
        {STEPS_C.map((s, k) => (
          <li key={s} className={k < i ? 'ok' : k === i ? 'now' : ''}>
            {/* 지금 하는 단계는 점 구슬이 돈다 */}
            <i>{k < i ? <svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" /></svg> : k === i ? <AiOrb state="shaping" size={20} /> : null}</i>
            <span>{s}{k === i && status ? <small>{clean(status)}</small> : null}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 화면 전체를 덮는 모션 (AI 만들기)
export function CakeMotion({ status = '', done = false, title = '케이크를 만들고 있어요', doneTitle = '케이크가 완성됐어요', note = '' }) {
  return (
    <div className={`cmo v-c ${done ? 'done' : ''}`} role="status" aria-live="polite">
      <div className={`cm-c-ic ${done ? 'ok' : ''}`}><CakeSVG className="still" />{done && <span className="cmo-check"><Icon n="check" /></span>}</div>
      <h2 key={done ? 'd' : 't'} className="cm-c-t">{done ? doneTitle : title}</h2>
      <p className="cmo-line">{done ? '잠시 후 결과를 보여 드릴게요' : 'AI가 사진을 그리고 있어요 · 보통 20~40초 걸려요'}</p>
      <MotionC done={done} status={status} />
      {note && !done && <p className="cmo-note"><Icon n="info" size="sm" />{note}</p>}
    </div>
  );
}

// 견적 요청을 보내는 모션: 가운데 내 케이크에서 비슷한 가게들로 요청서가 퍼져 나간다
export function QuoteSendMotion({ src, shops = [], onDone }) {
  const list = shops.slice(0, 7);
  const [k, setK] = useState(0);
  useEffect(() => {
    const ts = list.map((_, i) => setTimeout(() => setK(i + 1), 650 + i * 260));
    const end = setTimeout(() => onDone?.(), 650 + list.length * 260 + 1100);
    return () => { ts.forEach(clearTimeout); clearTimeout(end); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const all = k >= list.length;
  return (
    <div className="cmo qsend" role="status" aria-live="polite">
      <div className="qs-art">
        <span className="qs-wave w1" /><span className="qs-wave w2" /><span className="qs-wave w3" />
        <svg className="qs-lines" viewBox="0 0 300 300" aria-hidden="true">
          {list.map((_, i) => { const a = (i / list.length) * Math.PI * 2 - Math.PI / 2; return <line key={i} className={i < k ? 'on' : ''} x1="150" y1="150" x2={150 + Math.cos(a) * 118} y2={150 + Math.sin(a) * 118} />; })}
        </svg>
        <span className="qs-me"><img src={src} alt="" /></span>
        {list.map((q, i) => {
          const a = (i / list.length) * Math.PI * 2 - Math.PI / 2;
          return (
            <span key={q.id} className={`qs-shop ${i < k ? 'on' : ''}`} style={{ left: `${50 + Math.cos(a) * 39.5}%`, top: `${50 + Math.sin(a) * 39.5}%` }}>
              {q.main || q.photos?.[0] ? <img src={q.main || q.photos[0]} alt="" /> : <Icon n="store" />}
              <i><svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" /></svg></i>
            </span>
          );
        })}
      </div>
      <div className="cmo-txt">
        <h2 key={all ? 'all' : 'go'}>{all ? `가게 ${list.length}곳에 요청서를 보냈어요` : '비슷한 케이크를 만든 가게를 찾고 있어요'}</h2>
        <p className="cmo-line">{all ? '견적이 도착하는 대로 보여 드릴게요' : `${list[Math.max(0, k - 1)]?.name || '가게'}에 보내는 중`}</p>
      </div>
    </div>
  );
}

