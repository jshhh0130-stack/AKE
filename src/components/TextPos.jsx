// 문구 위치 고르기 — 주문서 · AI 만들기 · 수정 제안에서 같은 칩을 쓴다
//  기본 칩: 케이크 윗면 · 케이크 판 위 · 옆면 · 아래 띠 · 토퍼 (가게가 끈 곳은 list 에서 빠져 있다)
//  [+ 자세히]: 자리(위·가운데·아래·왼쪽·오른쪽) · 글자 크기(작게·보통·크게) · 모양(일자·테두리 따라 둥글게) · 판 위면 판의 위쪽/아래쪽
import { useState } from 'react';
import { TEXT_POS, TEXT_SPOT, TEXT_SIZE, TEXT_SHAPE, PLATE_SIDE, textPosLine } from '../lib/shopMenu.js';

const won1k = (a) => (a ? ` +${a % 1000 ? (a / 1000).toFixed(1) : a / 1000}천` : '');

// simple: AI 만들기용 — 글자 크기·모양 줄은 빼고 자리(판이면 판의 위·아래)만
export default function TextPos({ value = {}, onChange, list = null, showPrice = true, simple = false }) {
  const opts = list || TEXT_POS.filter((p) => p.def != null).map((p) => ({ ...p, add: 0 }));
  const [open, setOpen] = useState(!!(value.textSpot || value.textSize || value.textShape || value.plateSide));
  const cur = opts.some((p) => p.id === value.textPos) ? value.textPos : opts[0]?.id;
  const row = (label, items, key, def) => (
    <div className="tp-row">
      <span>{label}</span>
      <div className="chips wrap">
        {items.map(([id, nm]) => <button key={id} type="button" className={`chip sm ${(value[key] || def) === id ? 'on' : ''}`} onClick={() => onChange({ [key]: (value[key] || def) === id && !def ? null : id })}>{nm}</button>)}
      </div>
    </div>
  );
  const line = textPosLine({ ...value, textPos: cur });
  return (
    <div className="tpos-pick">
      <div className="chips wrap">
        {opts.map((p) => <button key={p.id} type="button" className={`chip ${cur === p.id ? 'on' : ''}`} onClick={() => onChange({ textPos: p.id, ...(p.id !== 'plate' ? { plateSide: null } : {}) })}>{p.name}{showPrice ? won1k(p.add) : ''}</button>)}
        <button type="button" className={`chip tp-more ${open ? 'on' : ''}`} onClick={() => setOpen(!open)}>{open ? '− 접기' : '+ 자세히'}</button>
      </div>
      {open && (
        <div className="tp-detail fadeup">
          {cur === 'plate' && row('판', PLATE_SIDE, 'plateSide', 'down')}
          {!(simple && cur === 'plate') && row('자리', TEXT_SPOT, 'textSpot', null)}
          {!simple && row('글자 크기', TEXT_SIZE, 'textSize', 'm')}
          {!simple && row('모양', TEXT_SHAPE, 'textShape', 'line')}
          {line && <div className="tp-line">주문서에 이렇게 적혀요 · <b>{line}</b></div>}
        </div>
      )}
    </div>
  );
}
