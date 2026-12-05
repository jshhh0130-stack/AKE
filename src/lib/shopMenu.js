// 가게별 메뉴 설정 (11/29 준희 추가)
// · 시트 맛: 사장님이 맛마다 켜고 끄기 + 없는 맛은 직접 추가 (menu.flavorOff, menu.customFlavors, 가격은 menu.flavors[id])
// · 문구 글자 수 상한: 사이즈마다 가게가 정함 (menu.textLimit) · 없으면 기본값(catalog SIZES.limit)
// · 문구 위치: 케이크 윗면 / 케이크 판 위 / 옆면 / 아래 띠 / 층 사이 / 토퍼 중 가게가 켜 둔 곳만 손님이 고름 (menu.textPos, 값 = 추가금, null = 안 함)
import { FLAVORS, RICE_FLAVORS, sizeOf } from '../data/catalog.js';

// 기본 칩 5개(윗면 · 판 위 · 옆면 · 아래 띠 · 토퍼)는 켜 둔다. 가게가 끈 곳은 손님에게 안 보인다.
export const TEXT_POS = [
  { id: 'top', name: '케이크 윗면', short: '윗면', def: 0 },
  { id: 'plate', name: '케이크 판 위', short: '판 위', def: 0 },
  { id: 'side', name: '옆면', short: '옆면', def: 0 },
  { id: 'bottom', name: '아래 띠', short: '아래 띠', def: 0 },
  { id: 'topper', name: '토퍼', short: '토퍼', def: 0 },
  { id: 'between', name: '케이크 층 사이', short: '층 사이', def: null },
];
// [+ 자세히]: 고른 위치 안에서 자리 · 글자 크기 · 모양 (+ 판 위면 판의 위쪽/아래쪽)
export const TEXT_SPOT = [['top', '위'], ['center', '가운데'], ['bottom', '아래'], ['left', '왼쪽'], ['right', '오른쪽']];
export const TEXT_SIZE = [['s', '작게'], ['m', '보통'], ['l', '크게']];
export const TEXT_SHAPE = [['line', '일자'], ['arc', '테두리 따라 둥글게']];
export const PLATE_SIDE = [['up', '판의 위쪽'], ['down', '판의 아래쪽']];
const nm = (list, id) => list.find((x) => x[0] === id)?.[1] || '';
// 주문서에 남기는 한 줄: 예) 윗면 · 아래 · 크게 · 둥글게
export function textPosLine(o = {}) {
  if (!o.textPos && !o.textSpot && !o.textSize && !o.textShape) return '';
  const p = TEXT_POS.find((x) => x.id === (o.textPos || 'top'));
  return [p?.short || '윗면', o.textPos === 'plate' && o.plateSide && nm(PLATE_SIDE, o.plateSide), o.textSpot && nm(TEXT_SPOT, o.textSpot), o.textSize && o.textSize !== 'm' && nm(TEXT_SIZE, o.textSize), o.textShape === 'arc' && '둥글게'].filter(Boolean).join(' · ');
}
// AI 그림 지시문용 영어 위치 설명
const SPOT_EN = { top: 'in the upper part', center: 'in the center', bottom: 'in the lower part', left: 'on the left side', right: 'on the right side' };
const SIZE_EN = { s: 'small', m: 'medium-sized', l: 'large, bold' };
export function textPosEn(o = {}) {
  const spot = o.textSpot ? ` ${SPOT_EN[o.textSpot]}` : '';
  const arc = o.textShape === 'arc' ? ', curving along the round edge' : ', in a straight line';
  const where = {
    top: `on the top of the cake${spot ? `,${spot} of the top` : ''}${arc}`,
    plate: `on the white cake board (not on the cake), ${o.plateSide === 'up' ? 'on the board area behind / above the cake' : 'on the board area in front of / below the cake'}${arc}`,
    side: `around the side wall of the cake${spot}`,
    bottom: 'on a piped buttercream band around the bottom edge of the cake',
    between: 'between the cake layers, visible on the side',
    topper: 'on a small flat cake topper sign stuck into the top of the cake',
  }[o.textPos || 'top'];
  return `${where}, ${SIZE_EN[o.textSize || 'm']} letters`;
}
export const DEFAULT_TEXT_POS = Object.fromEntries(TEXT_POS.map((p) => [p.id, p.def]));
export const textPosName = (id) => TEXT_POS.find((p) => p.id === id)?.name || '케이크 윗면';

// 추가 옵션 (주문서 [+ 옵션 더 보기]) — 가게가 켜고 끄고 값을 정한다 (menu.addons[id] = 값 · null = 안 함) + 직접 추가(menu.customAddons)
export const ADDONS = [
  { id: 'tier2', name: '2단으로', def: 20000 },
  { id: 'sheet', name: '시트 변경', def: 3000 },
  { id: 'creamplus', name: '크림 추가', def: 3000 },
  { id: 'candles', name: '초 추가', def: 1000 },
];
export function addonsOf(store) {
  const m = store?.menu || {};
  const a = m.addons || {};
  const base = ADDONS.filter((x) => a[x.id] !== null).map((x) => ({ ...x, price: a[x.id] ?? x.def, guess: a[x.id] == null }));
  const custom = (m.customAddons || []).filter((x) => x?.name).map((x) => ({ id: x.id, name: x.name, price: x.price || 0 }));
  return [...base, ...custom];
}
// 가게 사이즈: 기본 4개 중 켠 것 + 직접 추가한 사이즈
export function sizesOf(store, SIZES) {
  const m = store?.menu;
  const base = m ? SIZES.filter((z) => m.sizes?.[z.id] != null) : SIZES;
  const custom = (m?.customSizes || []).filter((z) => z?.name && z.price != null).map((z) => ({ limit: 15, ...z }));
  return [...base, ...custom];
}
// 대표 케이크 (사장님이 등록) — kind: 'lettering'(레터링·주문 케이크) | 'plain'(일반 케이크: 사이즈·픽업만 고르면 주문)
export const sigsOf = (store) => (store?.signature || []).filter((x) => x?.name);

// 주차 · 대기 공간 (가게 기본 정보) — shop.parking = { car: 'yes'|'near'|'no', wait: true, memo }
export const PARKING = [['yes', '주차 가능'], ['near', '근처에 주차'], ['no', '주차 어려움']];
export function parkingLine(p) {
  if (!p) return '';
  return [PARKING.find((x) => x[0] === p.car)?.[1], p.wait && '기다릴 자리 있음', p.memo?.trim()].filter(Boolean).join(' · ');
}
// 시간 칸 세 개 (운영·마감): 영업시간 = 픽업 받는 시간(pickupStart~End) · 무인 픽업 · 상담 가능
export function hoursOf(ops = {}) {
  return {
    open: ops.pickupStart && ops.pickupEnd ? `${ops.pickupStart}~${ops.pickupEnd}` : '',
    self: ops.selfOn && ops.selfStart && ops.selfEnd ? `${ops.selfStart}~${ops.selfEnd}` : '',
    talk: ops.talkStart && ops.talkEnd ? `${ops.talkStart}~${ops.talkEnd}` : ops.pickupStart && ops.pickupEnd ? `${ops.pickupStart}~${ops.pickupEnd}` : '',
  };
}

export function flavorsOf(store, rice) {
  const m = store?.menu;
  const off = m?.flavorOff || {};
  const base = (rice ? RICE_FLAVORS : FLAVORS).filter((f) => !off[f.id]);
  const custom = (m?.customFlavors || []).map((c) => { const p = m.flavors?.[c.id] || 0; return { id: c.id, name: c.name, add: [p, p], custom: true }; });
  const list = [...base, ...custom];
  return list.length ? list : (rice ? RICE_FLAVORS : FLAVORS).slice(0, 1);
}
export const textLimitOf = (store, size) => store?.menu?.textLimit?.[size] ?? sizeOf(size).limit;
export function textPosOf(store) {
  const tp = store?.menu?.textPos || DEFAULT_TEXT_POS;
  return TEXT_POS.filter((p) => tp[p.id] != null).map((p) => ({ ...p, add: tp[p.id] || 0 }));
}
