// 앱 전체 상태 — 이 기기 안(localStorage)에 저장. 다른 폰과는 lib/sync.js(암호화 중계)로 주고받는다.
import { useSyncExternalStore } from 'react';
import { DEFAULT_LOC } from '../data/catalog.js';

const KEY = 'dearcake:v2';
const NOTI_DEFAULT = { status: true, proof: true, chat: true, browser: false, sound: true };
export const CLEANED_STORES = '2026-12'; // 아래 cleanStores 를 이미 마친 상태 표시 (새로 시작하는 기기는 처음부터 마친 것으로)
export const initial = {
  v: 2,
  cleanedStores: CLEANED_STORES,
  role: null, // 'customer' | 'owner'
  seenGuide: false,
  seenTour: false, // 지도 첫 화면 안내(코치마크)를 봤는지
  loc: DEFAULT_LOC,
  radius: 5,
  locOk: false, // 위치 사용 안내를 보고 허용했는지
  favs: [], // 찜한 가게
  likes: [], // 관심 케이크 사진 (data/gallery.json id)
  recentQ: [], // 최근 검색어
  aiPics: [], // 내가 만든 AI 실사·그림판 사진 { id:'my-…', src, at, mode, opts, engine, edited, job }
  aiJobs: [], // 무료 대기열(AI Horde)에서 만드는 중인 사진 { id, hid, at, mode, opts, queue, wait }
  find: null, // 찾기 조건 { text, styles[], budget:[lo,hi], gu, sameDay, appOnly, photo:{thumb,...}, at }
  orders: [],
  quoteReqs: [], // 견적 요청 (lib/quotes.js) { id, src, o, area, shops:[{ id, name, sim, price, kind:'est'|'owner', state:'wait'|'arrived'|'declined' }], status }
  shop: null, // 사장님이 등록한 내 가게
  shopKeys: null, // { pub:{x,y}, priv: JWK, inbox } — 다른 폰에서 오는 주문을 받는 열쇠
  partners: {}, // 주문 링크·QR로 알게 된 입점 가게 프로필
  found: [], // '더 찾기'로 더한 가게
  goal: 3000000,
  me: null,
  notis: [], // 알림함
  notiSet: { c: { ...NOTI_DEFAULT }, o: { ...NOTI_DEFAULT } },
  worklog: [], // 근무 기록 { id, date, name, start, end, memo }
  staff: [{ name: '사장님', wage: 0 }],
  outbox: [],
  settings: { claudeKey: '', kakaoKey: '', googleKey: '', geminiKey: '', hfToken: '' },
};

// 12/06: 가게는 팀 목록 100곳만 — 이 기기에 저장된 '직접 등록한 가게'(내 가게 · 주문 링크로 알게 된 가게 · '더 찾기'로 더한 가게)와
//        예전 테스트 가게를 지우고, 거기에 딸린 예시 주문 · 대화 · 알림도 함께 정리한다. 새 버전을 처음 열 때 한 번만.
//        팀 가게 100곳의 사진·정보는 앱 안 데이터(src/data)라서 그대로 남는다. 손님이 팀 가게에 쓴 주문서(external)도 남긴다.
const arr = (x) => (Array.isArray(x) ? x : []);
export function cleanStores(s) {
  const shop = s.shop && typeof s.shop === 'object' ? s.shop : null;
  const partners = s.partners && typeof s.partners === 'object' && !Array.isArray(s.partners) ? s.partners : {};
  const found = arr(s.found);
  const gone = new Set([shop?.id, ...Object.keys(partners), ...found.map((x) => x?.id)].filter(Boolean));
  // 팀 목록 가게를 '내 가게'로 등록(체험)했던 것 — 가게(팀 정보)는 남으니 찜·주문서는 지우지 않는다
  const team = new Set([shop, ...Object.values(partners)].filter((x) => x?.id && x.no != null).map((x) => x.id));
  const orders = arr(s.orders), asks = arr(s.asks);
  const dropOrder = (o) => !o || typeof o !== 'object' || o.sample || o.tour || o.id === 'TOUR-DEMO' || !o.mine || (gone.has(o.storeId) && !(o.status === 'external' && team.has(o.storeId)));
  const dropAsk = (a) => !a || typeof a !== 'object' || !a.mine || (gone.has(a.storeId) && (!!a.chan || !team.has(a.storeId)));
  const goneOrders = new Set(orders.filter(dropOrder).map((o) => o?.id).filter(Boolean));
  // 알림 주소에 지운 주문 · 문의 · (팀 목록이 아닌) 가게 id가 들어 있으면 알림도 지운다
  const goneIds = new Set([...goneOrders, ...asks.filter(dropAsk).map((a) => a?.id).filter(Boolean), ...[...gone].filter((id) => !team.has(id))]);
  const linkGone = (link) => String(link || '').split(/[/?&=#]/).some((x) => goneIds.has(x));
  const quoteReqs = arr(s.quoteReqs)
    .map((r) => (r && typeof r === 'object' ? { ...r, shops: arr(r.shops).filter((q) => q && !(gone.has(q.id) && (q.kind === 'owner' || !team.has(q.id)))) } : null))
    .filter((r) => r && r.shops.length && !(r.orderId && goneOrders.has(r.orderId)));
  const left = { orders: orders.filter((o) => !dropOrder(o)), asks: asks.filter((a) => !dropAsk(a)) };
  const real = (x) => x && typeof x === 'object' && x.id;
  const n = { shops: gone.size, orders: orders.filter((o) => real(o) && dropOrder(o)).length + asks.filter((a) => real(a) && dropAsk(a)).length };
  return {
    shop: null, shopKeys: null, partners: {}, found: [], ...left, quoteReqs, outbox: [],
    notis: arr(s.notis).filter((x) => x && typeof x === 'object' && x.role !== 'o' && !linkGone(x.link)),
    favs: arr(s.favs).filter((id) => !gone.has(id) || team.has(id)),
    cleanedStores: CLEANED_STORES,
    cleanedNote: n.shops || n.orders ? n : null, // 처음 열 때 한 번 알려 준다 (App.jsx)
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...initial };
    const s = JSON.parse(raw);
    if (!s || typeof s !== 'object' || Array.isArray(s)) return { ...initial };
    if (s.cleanedStores !== CLEANED_STORES) Object.assign(s, cleanStores(s));
    // 11/26: 자동 확정 기본값을 껐다 → 예전 기본값(켜짐)으로 저장된 가게도 한 번만 끈다 (사장님이 다시 켤 수 있음)
    // 11/27: 지난 주문 한 번 초기화 (요청)
    if (!s.mig1127 && Array.isArray(s.orders)) { s.orders = s.orders.filter((o) => !(o.mine && ['done', 'canceled', 'declined'].includes(o.status))); s.mig1127 = true; }
    // 12/06: 진행 5단계(요청·확정·결제·제작·픽업) — 예전 '확정 + 예약금 입금' 주문은 '입금 확인'으로 읽는다
    if (Array.isArray(s.orders)) s.orders = s.orders.filter((o) => o && typeof o === 'object' && o.o).map((o) => (o.status === 'confirmed' && o.paid && !o.payMethod ? { ...o, status: 'paid' } : o));
    if (s.shop?.ops && !s.mig1126) { s.shop = { ...s.shop, ops: { ...s.shop.ops, autoConfirm: false } }; s.mig1126 = true; }
    return { ...initial, ...s, settings: { ...initial.settings, ...(s.settings || {}) }, notiSet: { c: { ...NOTI_DEFAULT, ...(s.notiSet?.c || {}) }, o: { ...NOTI_DEFAULT, ...(s.notiSet?.o || {}) } } };
  } catch { return { ...initial }; }
}
let state = load();
const subs = new Set();
let saveT = null;
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {
    // 저장 공간 부족 → 사진부터 줄인다
    try {
      const slim = { ...state, orders: state.orders.map((o) => ({ ...o, refThumb: null, imgs: {} })), find: state.find ? { ...state.find, photo: null } : null, aiPics: (state.aiPics || []).slice(0, 2) };
      localStorage.setItem(KEY, JSON.stringify(slim));
    } catch { console.warn('save failed', e); }
  }
}
// 앱을 닫거나 다른 앱으로 넘어갈 때 저장 대기 중인 내용을 바로 저장
const flush = () => { if (saveT) { clearTimeout(saveT); saveT = null; persist(); } };
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { saveT = null; persist(); }, 120);
}
export const getState = () => state;
export function setState(patch) {
  const next = typeof patch === 'function' ? patch(state) : { ...state, ...patch };
  if (next === state) return;
  state = next;
  save();
  subs.forEach((f) => f());
}
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const useApp = () => useSyncExternalStore(subscribe, getState);
export const onState = subscribe;

export const patchShop = (patch) => setState((s) => ({ ...s, shop: { ...s.shop, ...(typeof patch === 'function' ? patch(s.shop) : patch), updatedAt: new Date().toISOString() } }));
export function resetAll() { try { localStorage.removeItem(KEY); } catch { /* 무시 */ } state = { ...initial }; subs.forEach((f) => f()); }

// 다른 탭에서 바뀌면 반영
window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); subs.forEach((f) => f()); } });
