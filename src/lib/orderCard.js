// 주문 카드 사진 (11/29 준희 추가)
// 손님 주문서를 '사진 한 장'으로 만든다. 입점 전 가게에도 카톡·인스타로 사진만 보내면 되고,
// 카드 오른쪽 아래 QR 안에 주문 내용이 그대로 들어 있어서 사장님이 에이크 [+ 주문 추가]에 올리면 글자 인식 없이 주문서가 정확히 만들어진다.
// 모든 카드가 같은 틀이라, 쌓이면 그대로 주문 데이터가 된다.
import qrcode from 'qrcode-generator';
import { orderPhoto } from './designs.js';
import { orderView, flavorName } from './ordertext.js';
import { textPosName } from './shopMenu.js';
import { cakeSVG } from './cake.js';
import { sizeOf, SHAPES } from '../data/catalog.js';
import { fmtDate, range, won } from './util.js';

export const CARD_W = 1080, CARD_H = 1640;
export const CARD_PHOTO = { x: 60, y: 200, w: 960, h: 640 }; // 카드 속 디자인 사진 자리 (사장님 쪽에서 같은 비율로 잘라 쓴다)

const enc = (str) => { const b = new TextEncoder().encode(str); let s = ''; b.forEach((c) => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const dec = (s) => { let t = s.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; const bin = atob(t); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };

const KEEP = ['size', 'shape', 'design', 'cream', 'flavor', 'flavorName', 'text', 'noText', 'textPos', 'font', 'textColor', 'toppings', 'extras', 'date', 'time', 'request', 'allergy', 'plateText', 'candles', 'pickName'];
export function cardPayload(order) {
  const o = order.o || {};
  const oo = {};
  for (const k of KEEP) { let v = o[k]; if (typeof v === 'string' && v.length > 120) v = v.slice(0, 120); if (v == null || v === '' || v === false || (Array.isArray(v) && !v.length)) continue; oo[k] = v; }
  const p = { v: 1, id: order.id, s: order.storeId, sn: order.storeName, c: { n: order.customer?.name || '', p: order.customer?.phone || '' }, o: oo, e: [order.finalPrice ?? order.est?.lo ?? 0, order.finalPrice ?? order.est?.hi ?? 0] };
  return 'AKE1:' + enc(JSON.stringify(p));
}
export function readPayload(text) {
  if (!text || !text.startsWith('AKE1:')) return null;
  try { const p = JSON.parse(dec(text.slice(5))); return p && p.v === 1 && p.o ? p : null; } catch { return null; }
}

const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); if (/^https?:/.test(src)) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('사진을 불러오지 못했어요')); i.src = src; });
const F = '"Pretendard Variable", Pretendard, SUIT, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
function fit(x, str, maxW) {
  let s = String(str || '');
  if (x.measureText(s).width <= maxW) return s;
  while (s.length > 1 && x.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}
function rr(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

export async function makeOrderCard(order) {
  const o = order.o || {};
  const c = document.createElement('canvas'); c.width = CARD_W; c.height = CARD_H;
  const x = c.getContext('2d');
  try { await document.fonts?.ready; } catch { /* 글꼴은 없어도 그린다 */ }
  x.fillStyle = '#fff'; x.fillRect(0, 0, CARD_W, CARD_H);
  // 머리
  x.fillStyle = '#B03444'; x.font = `800 30px ${F}`; x.fillText('에이크 주문 카드', 60, 84);
  x.fillStyle = '#8A7F7A'; x.font = `500 26px ${F}`; x.textAlign = 'right'; x.fillText(`No. ${order.id}`, CARD_W - 60, 84); x.textAlign = 'left';
  x.fillStyle = '#2B2321'; x.font = `800 50px ${F}`; x.fillText(fit(x, `${order.storeName} 주문서`, 960), 60, 152);
  // 디자인 사진
  const P = CARD_PHOTO;
  x.save(); rr(x, P.x, P.y, P.w, P.h, 36); x.clip();
  x.fillStyle = '#F7F4F1'; x.fillRect(P.x, P.y, P.w, P.h);
  try {
    const src = orderPhoto(order) || 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(cakeSVG(orderView(order), { uid: 'card', fancy: true }).replace('<svg ', '<svg width="960" height="640" '));
    const im = await loadImg(src);
    const s = Math.max(P.w / im.width, P.h / im.height);
    const w = im.width * s, h = im.height * s;
    x.drawImage(im, P.x + (P.w - w) / 2, P.y + (P.h - h) / 2, w, h);
  } catch { /* 사진이 없으면 빈 자리 */ }
  x.restore();
  // 주문 내용
  const pos = o.textPos && o.textPos !== 'top' ? ` · ${textPosName(o.textPos)}` : '';
  const shape = o.shape && o.shape !== 'round' ? (SHAPES.find((s) => s.id === o.shape)?.name || '') + ' ' : '';
  const rows = [
    ['케이크', `${shape}${sizeOf(o.size).name}(${sizeOf(o.size).cm}cm) · ${flavorName(o)}`],
    ['레터링', o.noText ? '문구 없음' : `“${o.text}”${pos}`],
    o.plateText && ['판 문구', `“${o.plateText}”`],
    ['픽업', o.date ? `${fmtDate(o.date)} ${o.time || ''}` : '날짜 미정'],
    ['주문하는 분', [order.customer?.name, order.customer?.phone].filter(Boolean).join(' · ') || '-'],
    o.request && ['요청사항', o.request],
    o.allergy && ['알레르기', o.allergy],
    ['예상 금액', order.finalPrice != null ? won(order.finalPrice) : range(order.est?.lo, order.est?.hi)],
  ].filter(Boolean).slice(0, 7);
  const q = qrcode(0, 'L'); q.addData(cardPayload(order)); q.make();
  const n = q.getModuleCount(); const cell = Math.max(3, Math.floor(250 / (n + 8))); const QS = (n + 8) * cell; // 12/07: QR 작게 (340 → 250)
  const qx = CARD_W - 50 - QS, qy = CARD_H - 40 - QS;
  let y = P.y + P.h + 64; // 12/07: 글자·옵션을 크게 (입점 가게 주문 완료 화면처럼)
  for (const [k, v] of rows) {
    if (y > qy - 24) break; // QR 자리와 겹치면 그만 (주문 내용은 QR에 다 들어 있음)
    x.fillStyle = '#8A7F7A'; x.font = `500 32px ${F}`; x.fillText(k, 60, y);
    x.fillStyle = k === '알레르기' ? '#B86A12' : '#2B2321'; x.font = `700 36px ${F}`; x.fillText(fit(x, v, 960 - 240), 300, y);
    x.strokeStyle = '#F0EBE6'; x.lineWidth = 2; x.beginPath(); x.moveTo(60, y + 24); x.lineTo(CARD_W - 60, y + 24); x.stroke();
    y += 68;
  }
  // 아래: 안내 + QR (주문 내용이 그대로 들어 있음)
  // QR: 칸 크기는 정수 픽셀 + 둘레 여백 4칸 (카톡이 사진을 줄여도 읽히게, 시험: 600px로 줄여도 읽힘)
  x.fillStyle = '#fff'; x.fillRect(qx, qy, QS, QS);
  x.fillStyle = '#111';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) x.fillRect(qx + (col + 4) * cell, qy + (r + 4) * cell, cell, cell);
  // 12/07: 옆 '사장님께' 상자도 작게 (글자 크기는 그대로) — QR 아래 끝에 맞춘다
  const BH = Math.max(QS - 10, 226), by = CARD_H - 40 - BH;
  x.fillStyle = '#FBF6EF'; rr(x, 60, by, qx - 60 - 24, BH, 24); x.fill();
  x.fillStyle = '#2B2321'; x.font = `800 30px ${F}`; x.fillText('사장님께', 88, by + 48);
  x.fillStyle = '#5E5450'; x.font = `500 26px ${F}`;
  ['에이크 [+ 주문 추가]에 이 사진을', '올리면 주문서가 바로 만들어져요.', '오른쪽 QR에 주문 내용이 들어 있어요.'].forEach((t, i) => x.fillText(t, 88, by + 92 + i * 36));
  x.fillStyle = '#B03444'; x.font = `700 24px ${F}`; x.fillText('iAKE · 커스텀 케이크 주문', 88, by + BH - 20);
  return c.toDataURL('image/png');
}

// 카드 사진 보내기: 폰 공유(카톡·인스타 DM·문자) → 안 되면 사진으로 저장
export async function shareCard(dataURL, order) {
  const blob = await (await fetch(dataURL)).blob();
  const name = `에이크주문카드-${order.id}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: '케이크 주문 카드', text: `${order.storeName} 케이크 주문 카드예요` }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancel'; }
  }
  return saveCard(dataURL, order);
}
export function saveCard(dataURL, order) {
  const a = document.createElement('a'); a.href = dataURL; a.download = `에이크주문카드-${order.id}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  return 'saved';
}
