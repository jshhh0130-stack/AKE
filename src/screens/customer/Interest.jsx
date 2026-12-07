// 하단 탭 피드(/c/feed) = 가까운 가게 카드(이름·가격·거리·사진 수·가게 보기·정사각 사진).
//  한 장씩 보는 예전 인스타 피드는 /c/posts, 카테고리 둘러보기는 /c/browse.
//  저장(/c/saved) = 하트한 가게(favs)와 하트한 사진(likes).
//  예전 주소: /c/near · ?tab=near|shop → 피드, ?tab=feed → 한 장씩, ?tab=cake|?q=|?cat= → 둘러보기, ?cat=mine → 마이 케이크 › 만든 사진.
//  사진 크게 보기의 [주문] → 예상 견적 + 레터링 주문(문구만 바꿈) / 커스텀 주문(다 바꿈)
// 사진은 공개 AI 모델(FLUX.1 schnell)로 만든 '예시 사진'이다 — 실제 가게 작품이 아니라서 화면에 항상 표시한다.
// 입점 가게 사장님이 올린 작품 사진은 '가게 작품'으로 함께 보여 준다.
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { HomeButton } from '../../components/Logo.jsx';
import { CustomerTabBar } from '../../components/TabBar.jsx';
import { Empty, toast, PhotoPick, Header, Loading, Portal, Sheet, useBackClose } from '../../components/ui.jsx';
import { AiOrb } from '../../components/AiOrb.jsx';
import AIStudio from '../../components/AIStudio.jsx';
import Sketch from '../../components/Sketch.jsx';
import { removePic, saveEdited } from '../../lib/imagegen.js';
import { useApp, setState } from '../../lib/state.js';
import { nav, back, queryOf, navAfterSheet } from '../../lib/router.js';
import { getStores, rankStores, distKm, fmtKm, headlinePrice, keywordsOf, canOrderInApp, GUS } from '../../lib/stores.js';
import { SHOP_PHOTO_GROUPS, photoName } from '../../lib/shopPhotos.js';
import CAKE_CATS from '../../data/cakeCats.json';
import CAKE_TAGS from '../../data/cakeTags.json';
import { MAKE_CATS } from '../../data/makeCats.js';
import { PICKS } from '../../data/picks.js';
import { loadImage, toDataURL, analyzeImage, loadDataURL } from '../../lib/image.js';
import { shareText, ago, hash, range } from '../../lib/util.js';
import { estimate, basisText } from '../../lib/price.js';
import { SHAPES, SIZES, creamOf, optName, sizeOf, designOf } from '../../data/catalog.js';
import { StoreCard, usePlaces } from './Home.jsx';
import G from '../../data/gallery.json';

const BASE = import.meta.env.BASE_URL;
export const GALLERY = G.items || [];
export const imgS = (id) => `${BASE}gallery/s/${id}.webp`;
export const imgL = (id) => `${BASE}gallery/${id}.webp`;

// 비슷한 말 묶음 (검색어 → 태그)
const SYN = [
  ['생일', '생신', '버스데이', 'birthday', '파티'], ['연인', '커플', '남친', '여친', '남자친구', '여자친구', '사랑', '기념일', '주년', '100일', '발렌타인'],
  ['어버이날', '부모님', '엄마', '아빠', '효도', '환갑', '칠순', '카네이션'], ['핑크', '분홍', '베이비핑크', '진핑크'], ['하늘색', '하늘', '블루', '파랑', '스카이'],
  ['노랑', '노란', '옐로', '버터'], ['보라', '라벤더', '퍼플'], ['민트', '초록', '그린'], ['화이트', '흰', '하얀', '흰색'], ['초코', '초콜릿', '브라운', '코코아', '갈색'],
  ['빨강', '빨간', '레드'], ['곰돌이', '곰', '테디'], ['강아지', '댕댕이', '반려견', '멍멍이'], ['고양이', '냥이', '반려묘'], ['토끼', '토깽이'],
  ['플라워', '꽃', '장미', '수국', '데이지', '카네이션', '앙금', '생화'], ['레터링', '문구', '글씨', '글자'], ['캐릭터', '그림', '도안', '귀여운', '낙서'],
  ['빈티지', '프릴', '램버스', '레트로'], ['미니', '작은', '1인', '소형'], ['떡케이크', '떡', '설기', '전통'], ['하트', '러블리'], ['합격', '졸업', '입학', '축하', '승진', '취업'],
  ['감사', '스승의날', '선생님', '고마워'], ['돌', '첫돌', '아기', '백일'], ['응원', '퇴사', '고생', '위로', '수고'], ['드립', '초코드립'], ['딸기', '생딸기'], ['웨딩', '결혼', '2단'],
];
const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
const groupOf = (w) => SYN.find((g) => g.some((x) => norm(x) === w || (w.length >= 2 && norm(x).includes(w))));
const COLOR_WORD = { 핑크: ['pink', 'hotpink'], 하늘색: ['sky'], 노랑: ['butter'], 보라: ['lavender'], 민트: ['mint'], 화이트: ['white'], 초코: ['cocoa'], 빨강: ['hotpink'] };
function textScore(it, q) {
  const words = q.split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return 0;
  const hay = norm(it.t + ' ' + it.tags.join(' '));
  let sc = 0;
  for (const w of words) {
    let hit = hay.includes(w) ? 2 : 0;
    const g = groupOf(w);
    if (!hit && g && g.some((x) => hay.includes(norm(x)))) hit = 1.5;
    if (g && COLOR_WORD[g[0]]?.includes(it.cr)) hit += 1;
    if (!hit) return 0; // 모든 낱말이 맞아야
    sc += hit;
  }
  return sc;
}
function photoScore(it, an) {
  let s = 0;
  if (it.d === an.design) s += 3;
  if (it.cr === an.cream) s += 2.5;
  if ((an.palette || []).some((p) => p.cream === it.cr)) s += 1;
  if ((an.styles || []).some((x) => it.st.includes(x) && x !== 'lettering')) s += 1.5;
  return s;
}
const simScore = (a, b) => (a.d === b.d ? 3 : 0) + (a.cr === b.cr ? 2 : 0) + (a.sh === b.sh ? 1 : 0) + a.tags.filter((t) => b.tags.includes(t)).length * 0.8 + (a.st.some((x) => b.st.includes(x) && x !== 'lettering') ? 1 : 0);
const CATS = [
  { id: 'all', name: '전체' }, { id: 'liked', name: '저장한 케이크' }, { id: 'mine', name: '내가 만든 사진' },
  { id: '레터링', name: '레터링' }, { id: '빈티지', name: '빈티지' }, { id: '캐릭터', name: '그림·캐릭터' }, { id: '플라워', name: '플라워' },
  { id: '하트', name: '하트' }, { id: '미니', name: '미니' }, { id: '떡케이크', name: '떡케이크' }, { id: '초코', name: '초코' },
];
const inCat = (it, c) => it.tags.includes(c) || (c === '플라워' && it.st.includes('flower')) || (c === '캐릭터' && it.st.includes('character')) || (c === '하트' && it.sh === 'heart') || (c === '미니' && it.sz === 'mini');

const useLike = () => {
  const st = useApp();
  const likes = st.likes || [];
  const toggle = (id) => {
    const on = likes.includes(id);
    setState((s) => ({ ...s, likes: on ? (s.likes || []).filter((x) => x !== id) : [id, ...(s.likes || [])] }));
    if (!on) toast('저장한 사진에 담았어요');
  };
  return [likes, toggle];
};

function Tile({ it, liked, onLike, sc, maker }) {
  return (
    <div className="mi" role="button" tabIndex={0} onClick={() => nav(`/c/cake/${it.id}`)}>
      <div className="im" style={{ background: it.c || 'var(--cream2)' }}>
        <img src={imgS(it.id)} alt={it.t} loading="lazy" decoding="async" />
        <span className="ai">예시</span>
        {sc != null && <span className="sc">{sc}%</span>}
        <button className={`heart ${liked ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); onLike(); }} aria-label={liked ? '관심 빼기' : '관심 담기'}><Icon n="heart" /></button>
      </div>
      <div className="t">{it.t}</div>
      {maker && <button className="mk" onClick={(e) => { e.stopPropagation(); nav(`/store/${maker.id}`); }}>{maker.name} ›</button>}
    </div>
  );
}
// 사진마다 '이런 케이크 만드는 가게' 한 곳: 같은 스타일을 만드는 가까운 가게 중에서 골고루
function useMakers(st) {
  return useMemo(() => {
    const near = getStores(st).filter((s) => !s.hidden && s.lat != null).sort((a, b) => distKm(st.loc, a) - distKm(st.loc, b));
    const out = {};
    for (const it of GALLERY) {
      const want = (it.st || []).filter((x) => x !== 'lettering');
      const cand = near.filter((s) => (want.length ? want.some((w) => s.styles?.includes(w)) : s.styles?.includes('lettering'))).slice(0, 6);
      if (cand.length) out[it.id] = cand[hash(it.id) % cand.length];
    }
    return out;
  }, [st.loc.lat, st.loc.lng, st.shop, st.partners]); // eslint-disable-line react-hooks/exhaustive-deps
}
function WorkTile({ w }) {
  return (
    <div className="mi" role="button" tabIndex={0} onClick={() => nav(`/store/${w.store.id}`)}>
      <div className="im"><img decoding="async" src={w.src} alt={w.t} loading="lazy" /><span className="own">{w.sample ? '예시 사진' : '가게 작품'}</span></div>
      <div className="t">{w.t}</div>
      <button className="mk" onClick={(e) => { e.stopPropagation(); nav(`/store/${w.store.id}`); }}>{w.store.name} ›</button>
    </div>
  );
}

function Replace({ to }) {
  useEffect(() => { nav(to, { replace: true }); }, [to]);
  return null;
}
function Screen({ title, tab, backTo, extra, children, cls = '' }) {
  return (
    <div className={`screen fade ${cls}`}>
      <div className="apphdr">
        <HomeButton />
        {backTo && <button className="ib" onClick={() => nav(backTo, { replace: true })} aria-label="뒤로"><Icon n="back" /></button>}
        <h1>{title}</h1>
        {extra}
      </div>
      {children}
      <CustomerTabBar current={tab} />
    </div>
  );
}
// 예전 /c/near 는 피드 탭으로.
export function Nearby() {
  return <Replace to="/c/feed" />;
}
// 피드 탭: 가까운 가게 카드와 정사각 사진.
export function FeedPage() {
  return (
    <Screen title="피드" tab="/c/feed" extra={<button className="btn xs line" style={{ marginRight: 10 }} onClick={() => nav('/c/posts')}>한 장씩</button>}>
      <ShopFeed />
    </Screen>
  );
}
// 예전 인스타 피드(한 장씩). 피드 헤더에서 연다.
export function PostsPage() {
  return (
    <Screen title="한 장씩" tab="/c/feed" backTo="/c/feed" extra={<button className="btn xs line" style={{ marginRight: 10 }} onClick={() => nav('/c/browse')}>둘러보기</button>}>
      <InstaFeed />
    </Screen>
  );
}
// 카테고리로 보는 가게 사진. 예전 ?tab=cake.
export function BrowsePage({ path = '' }) {
  const cat0 = queryOf(path).get('cat') || 'all';
  return (
    <Screen title="둘러보기" tab="/c/feed" backTo="/c/posts">
      <CakeFeed cat0={cat0 === 'mine' || cat0 === 'liked' ? 'all' : cat0} />
    </Screen>
  );
}
// 저장: 하트한 가게 · 하트한 사진. /c/saved 와 예전 ?tab=store 가 여기로 온다.
export function SavedPage({ path = '' }) {
  const qq = queryOf(path);
  const photo = qq.get('tab') === 'photo' || qq.get('cat') === 'liked';
  const st = useApp();
  return (
    <Screen title="저장" tab="/c/saved" cls="savedpage">
      <div className="utabs">
        <button className={photo ? '' : 'on'} onClick={() => photo && nav('/c/saved', { replace: true })}>가게{st.favs.length > 0 && <small>{st.favs.length}</small>}</button>
        <button className={photo ? 'on' : ''} onClick={() => !photo && nav('/c/saved?tab=photo', { replace: true })}>사진{(st.likes || []).length > 0 && <small>{(st.likes || []).length}</small>}</button>
      </div>
      {photo ? <SavedPhotos /> : <SavedStores />}
    </Screen>
  );
}
export function Interest({ path }) {
  const qq = queryOf(path);
  const t = qq.get('tab') || '';
  const cat = qq.get('cat') || '';
  const q = qq.get('q') || '';
  if (t === 'near' || t === 'shop') return <Replace to="/c/feed" />;
  if (t === 'feed') return <Replace to="/c/posts" />;
  if (cat === 'mine') return <Replace to="/c/orders?made=1" />;
  if (t === 'cake' || q || (cat && cat !== 'liked')) return <BrowsePage path={path} />;
  return <SavedPage path={path} />;
}

// 케이크 둘러보기: 수원 가게들의 실제 케이크 사진을 AI 찾기와 같은 카테고리로 나눠서 (핀터레스트처럼)
const BROWSE_CATS = [['all', '전체'], ['liked', '저장한 케이크'], ...MAKE_CATS.filter((c) => c.id !== 'remake').map((c) => [c.id, c.name])];
function CakeFeed({ cat0 = 'all' }) {
  const st = useApp();
  usePlaces();
  const [likes, toggleLike] = useLike();
  const [cat, setCat] = useState(BROWSE_CATS.some((c) => c[0] === cat0) ? cat0 : 'all');
  const [n, setN] = useState(40);
  const [view, setView] = useState(null);
  const stores = getStores(st);
  const all = useMemo(() => {
    const byNo = new Map(stores.filter((s) => s.no != null && !s.hidden).map((s) => [s.no, s]));
    return SHOP_PHOTO_GROUPS.flatMap((g) => g.photos.map((p) => ({ ...p, id: `${g.no}-${p.n}`, cat: CAKE_CATS[`${g.no}-${p.n}`] || 'letter', shopName: g.name, store: byNo.get(g.no) || null })))
      .filter((p) => p.cat !== 'none');
  }, [stores.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => { const c = {}; all.forEach((p) => { c[p.cat] = (c[p.cat] || 0) + 1; }); return c; }, [all]);
  const list = useMemo(() => {
    let arr = cat === 'all' ? all : cat === 'liked' ? all.filter((p) => likes.includes(p.id)) : all.filter((p) => p.cat === cat);
    if (cat === 'all') arr = [...arr].sort((x, y) => (hash(x.id) % 997) - (hash(y.id) % 997)); // 가게가 골고루 섞이게
    return arr;
  }, [all, cat, likes.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="scroll with-tab">
      <div className="feedtop">
        <div className="chips">{BROWSE_CATS.filter(([id]) => id === 'all' || id === 'liked' || counts[id]).map(([id, name]) => <button key={id} className={`chip sm ${cat === id ? 'on' : ''}`} onClick={() => { setCat(id); setN(40); }}>{name}{id === 'liked' ? (likes.filter((x) => /^\d+-\d+$/.test(x)).length ? ` ${likes.filter((x) => /^\d+-\d+$/.test(x)).length}` : '') : id !== 'all' ? ` ${counts[id]}` : ''}</button>)}</div>
      </div>
      {list.length === 0 ? <Empty icon="heart">아직 저장한 케이크가 없어요.<br />마음에 드는 사진의 하트를 눌러 보세요.</Empty> : (
        <div className="masonry">
          {list.slice(0, n).map((p, i) => (
            <div key={p.id} className="mi" role="button" tabIndex={0} onClick={() => setView({ items: list, i })}>
              <div className="im">
                <img src={p.thumb} alt={p.shopName} loading="lazy" decoding="async" />
                <button className={`heart ${likes.includes(p.id) ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleLike(p.id); }} aria-label="관심"><Icon n="heart" /></button>
              </div>
              {p.store ? <button className="mk" onClick={(e) => { e.stopPropagation(); nav(`/store/${p.store.id}`); }}>{p.shopName} ›</button> : <div className="t">{p.shopName}</div>}
            </div>
          ))}
        </div>
      )}
      {list.length > n && <div style={{ padding: '8px 16px 20px' }}><button className="btn line block" onClick={() => setN(n + 40)}>더 보기 · {list.length - n}장 남음</button></div>}
      {view && <ShopPhotoViewer group={{ name: '', s: null, photos: view.items }} index={view.i} onClose={() => setView(null)} />}
    </div>
  );
}

// ── 피드 가게 사진: 들어올 때마다 한 번 섞고, 스크롤·뒤로가기 동안은 그 순서를 유지 ──
const FEED_ORDER = 'ake-feed-order';
const FEED_KEEP = 'ake-feed-keep';
function fisherYates(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
// 같은 뜻의 태그는 하나로 (태그 줄과 사진 시트가 같은 이름을 쓴다)
const TAG_SAME = { '2단케이크': '2단', 미니케이크: '미니', 피규어: '입체', 그림: '캐릭터', '그림·캐릭터': '캐릭터' };
function feedTags(s) {
  if (!s) return [];
  const raw = s.tags || PICKS.find((p) => p.no === s.no)?.tags || '';
  const extra = String(raw).replace(/\(.*?\)/g, '').split(/[,，·/]/).map((t) => t.trim()).filter(Boolean).map((t) => TAG_SAME[t] || t);
  return [...new Set([...keywordsOf(s, 8).map((t) => TAG_SAME[t] || t), ...extra])].slice(0, 6);
}
// 피드 필터: 지역 · 거리 · 가격대 · 용도 · 그림 종류 · 당일 픽업.
//  가격대와 당일 픽업은 정보가 확인된 가게만 맞는 것으로 본다(수원 평균값은 쓰지 않음). 사진마다 가격을 붙이지는 않고 칩으로만 거른다.
//  용도(생일·퇴직·칠순·기념일·축하)는 케이크에 적힌 문구로, 그림 종류는 케이크 위 그림으로 나눈 표(data/cakeTags.json · data/cakeCats.json)를 쓴다.
const NO_FILTER = { gu: '', km: 0, budget: '', sameDay: false, use: '', draw: '' };
const FEED_KM = [1, 3, 5];
const FEED_FILTER = 'ake-feed-filter';
const FEED_BUDGETS = [['p1', '1만원대', 10000, 19999], ['p2', '2만원대', 20000, 29999], ['p3', '3만원대', 30000, 39999], ['p4', '4만원대', 40000, 49999], ['p5', '5만원 이상', 50000, Infinity]];
const USES = [['bday', '생일'], ['retire', '퇴직'], ['elder', '칠순'], ['anniv', '기념일'], ['congrats', '축하']];
const DRAWS = [['character', '캐릭터'], ['pet', '반려동물'], ['person', '인물']];
const DRAW_OF_CAT = { character: 'character', emoji: 'character', pet: 'pet', person: 'person' };
const usesOf = (id) => CAKE_TAGS[id]?.o || [];
const drawOf = (id) => CAKE_TAGS[id]?.d || DRAW_OF_CAT[CAKE_CATS[id]] || '';
// 확인된 가격표만: 사장님 메뉴(사이즈 · 직접 추가한 사이즈) → 공개 가격(크기마다 [최저, 최고])
function priceSpans(s) {
  if (!s) return [];
  if (s.menu) return [...Object.values(s.menu.sizes || {}).filter((v) => v != null).map((v) => [v, v]), ...(s.menu.customSizes || []).filter((z) => z?.price != null).map((z) => [z.price, z.price])];
  if (s.price) return Object.values(s.price).filter(Array.isArray).map(([a, b]) => [a, b ?? a]);
  return [];
}
// 그 가격대 케이크가 하나라도 있는 가게
const BUDGET_TEST = (id, s) => {
  const b = FEED_BUDGETS.find((x) => x[0] === id);
  return !!b && priceSpans(s).some(([lo, hi]) => lo <= b[3] && hi >= b[2]);
};
const passFeed = (p, f) => {
  const g = p.g;
  return (!f.gu || g.gu === f.gu) && (!f.km || g.d <= f.km) && (!f.budget || BUDGET_TEST(f.budget, g.s)) && (!f.sameDay || g.s?.sameDay === true)
    && (!f.use || usesOf(p.id).includes(f.use)) && (!f.draw || drawOf(p.id) === f.draw);
};
const filterN = (f) => ['gu', 'km', 'budget', 'sameDay', 'use', 'draw'].filter((k) => f[k]).length;
// 예전에 저장된 필터(가격 칸 이름이 달랐음)도 문제없이 읽는다
const cleanFilter = (f = {}) => ({
  ...NO_FILTER, ...f,
  budget: FEED_BUDGETS.some((b) => b[0] === f.budget) ? f.budget : '',
  use: USES.some((u) => u[0] === f.use) ? f.use : '',
  draw: DRAWS.some((d) => d[0] === f.draw) ? f.draw : '',
});
function FeedFilter({ items, value, onApply, onClose }) {
  const [f, setF] = useState(value);
  const count = (patch) => items.filter((p) => passFeed(p, { ...f, ...patch })).length;
  const total = count({});
  const opt = (key, v, off, name) => {
    const on = f[key] === v, c = count({ [key]: v });
    return <button key={name} type="button" aria-pressed={on} disabled={!on && c === 0} className={`chip ${on ? 'on' : ''}`} onClick={() => setF({ ...f, [key]: on ? off : v })}>{name}<small>{c}장</small></button>;
  };
  return (
    <Sheet open onClose={onClose} title="필터"
      footer={<div className="ff-foot"><button className="btn line" onClick={() => setF(NO_FILTER)}>초기화</button><button className="btn pri grow" disabled={!total} onClick={() => onApply(f)}>{total ? `사진 ${total}장 보기` : '맞는 사진이 없어요'}</button></div>}>
      <div className="ff-sec"><b>지역</b><div className="chips wrap">{GUS.map((g) => opt('gu', g, '', g))}</div></div>
      <div className="ff-sec"><b>거리</b><div className="chips wrap">{FEED_KM.map((k) => opt('km', k, 0, `${k}km 안`))}</div></div>
      <div className="ff-sec"><b>가격대</b><div className="chips wrap">{FEED_BUDGETS.map(([id, name]) => opt('budget', id, '', name))}</div><small className="ff-note">가격이 확인된 가게만 나와요. 그 가격대 케이크가 있는 가게예요.</small></div>
      <div className="ff-sec"><b>용도</b><div className="chips wrap">{USES.map(([id, name]) => opt('use', id, '', name))}</div><small className="ff-note">케이크에 적힌 문구로 나눴어요. 칠순에는 환갑·팔순도 함께 나와요.</small></div>
      <div className="ff-sec"><b>그림 종류</b><div className="chips wrap">{DRAWS.map(([id, name]) => opt('draw', id, '', name))}</div><small className="ff-note">케이크 위 그림으로 나눴어요.</small></div>
      <div className="ff-sec"><b>픽업</b><div className="chips wrap">{opt('sameDay', true, false, '당일 픽업')}</div><small className="ff-note">당일 픽업이 확인된 가게만 나와요.</small></div>
    </Sheet>
  );
}
// 바닥에 가까워지면 다음 사진을 이어서 보여 준다 (n이 바뀔 때마다 새로 지켜봐서 화면이 다 찰 때까지 이어진다)
function ScrollMore({ onMore }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.IntersectionObserver) { onMore(); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); onMore(); } }, { root: el.closest('.scroll'), rootMargin: '0px 0px 900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} aria-hidden="true" style={{ height: 1 }} />;
}
function ShopFeed() {
  const st = useApp();
  usePlaces();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(() => {
    // 가게를 보고 돌아왔을 때만 고른 필터를 되살린다
    try { if (sessionStorage.getItem(FEED_KEEP) === '1') return cleanFilter(JSON.parse(sessionStorage.getItem(FEED_FILTER) || '{}')); } catch { /* 처음부터 */ }
    return NO_FILTER;
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const applyFilter = (f) => {
    setFilter(f); setN(24); setFilterOpen(false);
    try { sessionStorage.setItem(FEED_FILTER, JSON.stringify(f)); } catch { /* 이번 화면만 유지 */ }
  };
  const [tag, setTag] = useState('');
  const [n, setN] = useState(24);
  const [info, setInfo] = useState(null); // 사진 탭 → 가게 정보 시트
  const [pick, setPick] = useState(false);
  const orderRef = useRef(undefined); // undefined = 아직, null = 새로 섞기, array = 복원
  if (orderRef.current === undefined) {
    let saved = null;
    try {
      if (sessionStorage.getItem(FEED_KEEP) === '1') saved = JSON.parse(sessionStorage.getItem(FEED_ORDER) || 'null');
      sessionStorage.removeItem(FEED_KEEP);
    } catch { saved = null; }
    orderRef.current = saved;
  }
  const stores = getStores(st);
  const base = useMemo(() => {
    const byNo = new Map(stores.filter((s) => s.no != null && !s.hidden).map((s) => [s.no, s]));
    return SHOP_PHOTO_GROUPS.map((g) => {
      const s = byNo.get(g.no) || null;
      return { ...g, s, gu: s?.gu || PICKS.find((p) => p.no === g.no)?.gu || '', d: s?.lat != null ? distKm(st.loc, s) : 999 };
    });
  }, [stores.length, st.loc.lat, st.loc.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const photos = useMemo(() => {
    const flat = base.flatMap((g) => g.photos.map((p) => ({ ...p, g, id: `${g.no}-${p.n}` })));
    if (!flat.length) return [];
    const byId = new Map(flat.map((p) => [p.id, p]));
    if (Array.isArray(orderRef.current) && typeof orderRef.current[0] !== 'string') orderRef.current = null;
    if (!orderRef.current) {
      const next = fisherYates(flat);
      orderRef.current = next.map((p) => p.id);
      try { sessionStorage.setItem(FEED_ORDER, JSON.stringify(orderRef.current)); } catch { /* 이번 화면만 유지 */ }
      return next;
    }
    const out = orderRef.current.map((id) => byId.get(id)).filter(Boolean);
    const seen = new Set(out.map((p) => p.id));
    for (const p of flat) if (!seen.has(p.id)) out.push(p);
    return out;
  }, [base]);
  // 사진 시트에 나오는 태그를 모아 들어올 때마다 섞어서 보여 준다
  const tagsByNo = useMemo(() => new Map(base.map((g) => [g.no, feedTags(g.s)])), [base]);
  const tagRank = useRef(new Map());
  const tagRow = useMemo(() => {
    const all = [...new Set([...tagsByNo.values()].flat())];
    for (const t of all) if (!tagRank.current.has(t)) tagRank.current.set(t, Math.random());
    return all.sort((a, b) => tagRank.current.get(a) - tagRank.current.get(b));
  }, [tagsByNo]);
  const qq = norm(q);
  const shown = photos.filter((p) => passFeed(p, filter) && (!tag || tagsByNo.get(p.g.no)?.includes(tag)) && (!qq || norm(p.g.name).includes(qq)));
  const openStore = (id) => {
    try { sessionStorage.setItem(FEED_KEEP, '1'); } catch { /* 순서 유지 실패해도 이동 */ }
    setInfo(null);
    navAfterSheet(`/store/${id}`, {}); // 시트를 닫는 '뒤로가기'가 끝난 뒤 이동
  };
  const priceOf = (s) => { const hp = s ? headlinePrice(s) : null; return hp ? range(hp.lo, hp.hi, true) : ''; };
  return (
    <div className="scroll with-tab">
      <div className="feedtop">
        <div className="feedfind">
          <div className="qbox">
            <Icon n="search" size="sm" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setN(24); }} placeholder="가게 이름으로 찾기" aria-label="가게 이름으로 찾기" />
            {q && <button className="x" onClick={() => setQ('')} aria-label="지우기"><Icon n="close" size="sm" /></button>}
          </div>
          <button type="button" className={`feedfilter ${filterN(filter) ? 'on' : ''}`} aria-haspopup="dialog" onClick={() => setFilterOpen(true)}><Icon n="sliders" size="sm" />필터{filterN(filter) > 0 && <i>{filterN(filter)}</i>}</button>
        </div>
        <div className="chips" role="group" aria-label="태그로 보기">{tagRow.map((t) => <button key={t} aria-pressed={tag === t} className={`chip sm ${tag === t ? 'on' : ''}`} onClick={() => { setTag(tag === t ? '' : t); setN(24); }}>{t}</button>)}</div>
      </div>
      {shown.length === 0 && <Empty icon="search">찾는 가게 사진이 없어요.</Empty>}
      {shown.length === 0 && filterN(filter) > 0 && <div style={{ padding: '0 16px 20px' }}><button className="btn line block" onClick={() => applyFilter(NO_FILTER)}>필터 초기화</button></div>}
      <div className="masonry">
        {shown.slice(0, n).map((p) => (
          <div key={p.id} className="mi" role="button" tabIndex={0} onClick={() => { setPick(false); setInfo(p); }}>
            <div className="im"><img src={p.thumb} alt={`${p.g.name} ${photoName(p)}`} loading="lazy" decoding="async" />{p.main && <span className="own">대표</span>}</div>
          </div>
        ))}
      </div>
      {shown.length > n && <ScrollMore key={n} onMore={() => setN((x) => x + 24)} />}
      <div className="xs muted" style={{ padding: '0 16px 16px' }}>사진은 카카오맵 · 네이버 블로그에 올라온 사진이에요.</div>
      {filterOpen && <Portal><FeedFilter items={photos} value={filter} onApply={applyFilter} onClose={() => setFilterOpen(false)} /></Portal>}
      {info && (
        <Portal>
          <Sheet open onClose={() => { setPick(false); setInfo(null); }} title={info.g.s ? <button type="button" className="kmdrop" onClick={() => openStore(info.g.s.id)}><span>{info.g.name}</span><Icon n="down" size="sm" /></button> : info.g.name}
            footer={info.g.s ? <button className="btn pri block" onClick={() => setPick(true)}>주문하기</button> : null}>
            {info.thumb && <img loading="lazy" decoding="async" className="fsheet-photo" src={info.url || info.thumb} alt="" />}
            {priceOf(info.g.s) && <div className="sg-pr fsheet-pr">{canOrderInApp(info.g.s) ? '' : '예상 견적 '}{priceOf(info.g.s)}</div>}
            <div className="fsheet-meta">{[info.g.gu, info.g.d < 999 ? fmtKm(info.g.d) : null, `사진 ${info.g.photos.length}장`].filter(Boolean).join(' · ')}</div>
            {feedTags(info.g.s).length > 0 && <div className="fsheet-tags">{feedTags(info.g.s).map((t) => <span key={t} className="tag">{t}</span>)}</div>}
            {!info.g.s && <div className="xs muted" style={{ marginTop: 10 }}>이 가게 정보를 아직 불러오지 못했어요.</div>}
          </Sheet>
          {pick && info.g.s && (
            <OrderChoice store={info.g.s} photo={info} onClose={() => setPick(false)} onGo={(mode) => {
              const path = `/order/${info.g.s.id}?pick=sp${info.n}&mode=${mode}`;
              try { sessionStorage.setItem(FEED_KEEP, '1'); } catch { /* 순서만 놓칠 수 있음 */ }
              setPick(false);
              setInfo(null);
              navAfterSheet(path, {});
            }} />
          )}
        </Portal>
      )}
    </div>
  );
}
// ── 피드: 인스타그램처럼 한 줄에 사진 한 장 (가까운 가게부터, 가게가 번갈아 나오게) ──
function InstaFeed() {
  const st = useApp();
  usePlaces();
  const [likes, toggleLike] = useLike();
  const [n, setN] = useState(12);
  const [view, setView] = useState(null); // { g, i }
  const stores = getStores(st);
  const posts = useMemo(() => {
    const byNo = new Map(stores.filter((s) => s.no != null && !s.hidden).map((s) => [s.no, s]));
    const groups = SHOP_PHOTO_GROUPS.map((g) => {
      const s = byNo.get(g.no) || null;
      return { ...g, s, gu: s?.gu || PICKS.find((p) => p.no === g.no)?.gu || '', d: s?.lat != null ? distKm(st.loc, s) : 999 };
    }).sort((a, b) => a.d - b.d);
    // 한 바퀴에 가게마다 한 장씩 (한 가게가 피드를 다 차지하지 않게)
    const out = [];
    const max = Math.max(0, ...groups.map((g) => g.photos.length));
    for (let r = 0; r < max; r++) for (const g of groups) if (g.photos[r]) out.push({ g, i: r, p: g.photos[r], id: `${g.no}-${g.photos[r].n}` });
    return out;
  }, [stores.length, st.loc.lat, st.loc.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleFav = (s) => {
    if (!s) { toast('이 가게는 지도에서 아직 찾지 못했어요'); return; }
    const on = st.favs.includes(s.id);
    setState((x) => ({ ...x, favs: on ? x.favs.filter((i) => i !== s.id) : [...x.favs, s.id] }));
    toast(on ? '저장에서 뺐어요' : '저장한 가게에 담았어요');
  };
  const share = async (g) => {
    const url = g.s ? `${location.href.split('#')[0]}#/store/${g.s.id}` : location.href.split('#')[0];
    const r = await shareText({ title: g.name, text: `${g.name} 케이크 — 에이크`, url });
    if (r === 'copied') toast('링크를 복사했어요');
  };
  if (!posts.length) return <div className="scroll with-tab"><Empty icon="image">아직 피드에 올라온 사진이 없어요.</Empty></div>;
  return (
    <div className="scroll with-tab ig-feed">
      {posts.slice(0, n).map(({ g, i, p, id }) => {
        const liked = likes.includes(id);
        const fav = g.s && st.favs.includes(g.s.id);
        const pr = g.s?.price?.h1 ? `1호 ${range(g.s.price.h1[0], g.s.price.h1[1], true)}` : g.s?.priceNote || '';
        return (
          <article key={id} className="ig-post">
            <div className="ig-head">
              <button className="ig-av" onClick={() => g.s && nav(`/store/${g.s.id}`)} aria-label={`${g.name} 가게 보기`}><img decoding="async" src={g.photos[0].thumb} alt="" loading="lazy" /></button>
              <div className="ig-who" role="button" tabIndex={0} onClick={() => g.s && nav(`/store/${g.s.id}`)}>
                <b>{g.name}</b>
                <small>{[g.gu, g.d < 999 ? fmtKm(g.d) : null].filter(Boolean).join(' · ') || '수원'}</small>
              </div>
              {g.s && <button className="ig-go" onClick={() => nav(`/store/${g.s.id}`)}>가게 보기</button>}
            </div>
            <div className="ig-img" role="button" tabIndex={0} onClick={() => setView({ g, i })} onDoubleClick={() => { if (!liked) toggleLike(id); }} style={{ aspectRatio: `${p.w || 4} / ${p.h || 5}` }}>
              <img src={p.url} alt={`${g.name} ${photoName(p)}`} loading="lazy" decoding="async" />
            </div>
            <div className="ig-acts">
              <button className={liked ? 'on' : ''} onClick={() => toggleLike(id)} aria-label={liked ? '좋아요 취소' : '좋아요'}><Icon n="heart" fill={liked} /></button>
              <button onClick={() => share(g)} aria-label="공유"><Icon n="share" /></button>
              <span className="grow" />
              <button className={fav ? 'on' : ''} onClick={() => toggleFav(g.s)} aria-label={fav ? '찜 빼기' : '찜하기'}><Icon n="bookmark" fill={fav} /></button>
            </div>
            <div className="ig-cap"><b>{g.name}</b> {photoName(p)}{pr ? <span className="ig-pr"> · {pr}</span> : null}</div>
            {p.src && <a className="ig-src" href={p.src} target="_blank" rel="noreferrer">사진 출처: {p.credit} ›</a>}
          </article>
        );
      })}
      {posts.length > n ? <div style={{ padding: '6px 16px 22px' }}><button className="btn line block" onClick={() => setN(n + 12)}>더 보기 · {posts.length - n}장 남음</button></div>
        : <div className="xs muted center" style={{ padding: '6px 16px 22px' }}>사진을 다 봤어요. 사진은 카카오맵 · 네이버 블로그에 올라온 사진이에요.</div>}
      {view && <ShopPhotoViewer group={view.g} index={view.i} onClose={() => setView(null)} />}
    </div>
  );
}

// 사진 크게 보기의 [주문]: 이 케이크 예상 견적 + 레터링 주문 / 커스텀 주문 고르기
// (사진 보기 창 안에 겹쳐 띄움 · 고르면 사진 창을 닫는 '뒤로가기'가 끝난 뒤 주문서로)
export function baseOrderOf(store) {
  const sizes = store?.menu ? SIZES.filter((z) => store.menu.sizes?.[z.id] != null).map((z) => z.id) : SIZES.map((z) => z.id);
  const size = sizes.includes('h1') ? 'h1' : sizes[0] || 'h1';
  return { size, shape: 'round', design: 'simple', cream: 'white', flavor: 'vanilla', text: '', noText: true, toppings: [], extras: [] };
}
function OrderChoice({ store, photo, onGo, onClose }) {
  const est = useMemo(() => estimate(store, baseOrderOf(store)), [store]);
  const base = baseOrderOf(store);
  return (
    <div className="ordsheet-wrap" role="dialog" aria-modal="true" aria-label="주문 방법 고르기">
      <div className="ordsheet-bg" onClick={onClose} />
      <div className="ordsheet">
        <div className="ordsheet-grab" />
        <div className="ordsheet-head">
          <div className="ordsheet-th">{photo ? <img loading="lazy" decoding="async" src={photo.thumb || photo.url} alt="" /> : null}</div>
          <div className="grow" style={{ minWidth: 0 }}>
            <small>{store.name}</small>
            <b>예상 견적 약 {est.lo === est.hi ? range(est.lo) : range(est.lo, est.hi)}</b>
            <span>{sizeOf(base.size).name} 기본 · {basisText(est.basis)}</span>
          </div>
          <button className="ordsheet-x" onClick={onClose} aria-label="닫기"><Icon n="close" size="sm" /></button>
        </div>
        <button className="ordsheet-opt" onClick={() => onGo('lettering')}>
          <span className="ic"><Icon n="text" /></span>
          <span className="grow"><b>레터링 주문</b><small>사진 속 케이크 그대로, 문구만 바꿔요</small></span>
          <Icon n="right" size="sm" />
        </button>
        <button className="ordsheet-opt" onClick={() => onGo('custom')}>
          <span className="ic"><Icon n="palette" /></span>
          <span className="grow"><b>커스텀 주문</b><small>사이즈·맛·크림·디자인까지 다 바꿀 수 있어요 (금액이 달라질 수 있어요)</small></span>
          <Icon n="right" size="sm" />
        </button>
        <div className="ordsheet-note">최종 금액은 사장님이 주문서를 보고 정해요.</div>
      </div>
    </div>
  );
}

// 가게 사진 크게 보기: 옆으로 넘기기 · 출처 · 가게 보기 · 주문(레터링 / 커스텀)
function ShopPhotoViewer({ group, index, onClose }) {
  const [i, setI] = useState(index);
  const close = useBackClose(onClose);
  const x0 = useMemo(() => ({ v: null }), []);
  const [pick, setPick] = useState(false); // [주문] 고르기 창
  const len = group.photos.length;
  const p = group.photos[i];
  const gs = p.store !== undefined ? p.store : group.s, gname = p.shopName || group.name;
  const go = (path) => { navAfterSheet(path, {}); close(); }; // 창을 닫는 '뒤로가기'가 끝난 뒤 이동
  return (
    <Portal>
      <div className="spv" role="dialog" aria-modal="true" aria-label={`${group.name} 사진`}>
        <div className="spv-top"><button onClick={close} aria-label="닫기"><Icon n="close" /></button><b className="grow">{gname}</b><span>{i + 1} / {len}</span></div>
        <div className="spv-img" onPointerDown={(e) => { x0.v = e.clientX; }} onPointerUp={(e) => { if (x0.v == null) return; const dx = e.clientX - x0.v; x0.v = null; if (dx < -40 && i < len - 1) setI(i + 1); if (dx > 40 && i > 0) setI(i - 1); }}>
          <img loading="lazy" decoding="async" src={p.url} alt={photoName(p)} draggable={false} />
          {i > 0 && <button className="nav l" onClick={() => setI(i - 1)} aria-label="이전 사진">‹</button>}
          {i < len - 1 && <button className="nav r" onClick={() => setI(i + 1)} aria-label="다음 사진">›</button>}
        </div>
        <div className="spv-info">{gs ? <button type="button" className="kmdrop" onClick={() => go(`/store/${gs.id}`)}><span>{gname}</span><Icon n="down" size="sm" /></button> : <b>{gname}</b>}<a href={p.src} target="_blank" rel="noreferrer">사진 출처: {p.credit} ›</a></div>
        <div className="spv-btns">
          {gs ? <button className="btn pri block" onClick={() => setPick(true)}>주문하기</button> : <div className="xs muted center" style={{ width: '100%' }}>이 가게는 지도에서 아직 찾지 못했어요.</div>}
        </div>
        {pick && gs && <OrderChoice store={gs} photo={p} onClose={() => setPick(false)} onGo={(mode) => { setPick(false); go(`/order/${gs.id}?pick=sp${p.n}&mode=${mode}`); }} />}
      </div>
    </Portal>
  );
}

// 내가 만든 사진 (AI 실사 · 그림판) — 만드는 중인 것도 함께
export function MadeCakes() {
  return <MyPics onNew={() => nav('/c/make')} />;
}
function MyPics({ onNew }) {
  const st = useApp();
  const pics = st.aiPics || [], jobs = st.aiJobs || [];
  return (<>
    <div className="feedinfo"><Icon n="info" />AI 실사·그림판으로 만든 사진이에요. 이 기기에만 저장돼요(최근 8장).</div>
    <div style={{ padding: '0 16px 14px' }}><button className="btn sec block sm" onClick={onNew}><Icon n="sparkle" size="sm" />새 AI 실사 사진 만들기</button></div>
    {pics.length + jobs.length === 0 ? <Empty icon="image">아직 만든 사진이 없어요.<br />지도의 ‘AI로 케이크 가게 찾기’에서 사진을 넣거나<br />위 버튼으로 만들어 보세요.</Empty> : (
      <div className="masonry">
        {jobs.map((j) => <div key={j.id} className="mi"><div className="im mwait"><AiOrb state="working" size={32} /><span>만드는 중<br />{j.queue != null ? `앞에 ${j.queue}명 · 약 ${Math.max(1, Math.round((j.wait || 60) / 60))}분` : '줄 서는 중'}</span></div><div className="t">AI 실사 사진</div></div>)}
        {pics.map((p) => <div key={p.id} className="mi" role="button" tabIndex={0} onClick={() => nav(`/c/cake/${p.id}`)}><div className="im"><img loading="lazy" decoding="async" src={p.src} alt="" /><span className="ai">{p.edited ? '그림판' : 'AI'}</span></div><div className="t">{p.memo || (p.edited ? '그림판으로 고친 사진' : 'AI 실사 사진')}</div><div className="s">{ago(new Date(p.at).toISOString())}</div></div>)}
      </div>
    )}
  </>);
}

// 사진 한 장으로 가게 찾기: '사진으로 찾기' 조건으로 넣고 지도로 (가게를 고르면 주문서에도 미리 채워져요)
export async function findWithPhoto(src, o = {}) {
  try {
    const el = await loadDataURL(src);
    const an = analyzeImage(el);
    const design = o.design || an.design;
    const styles = (o.styles?.length ? o.styles : design === 'character' ? ['character'] : design === 'flower' ? ['flower'] : design === 'photo' ? ['photo'] : ['lettering']).filter((x) => x !== 'custom');
    setState((s) => ({ ...s, find: { text: '', q: '', styles, budget: null, gu: null, sameDay: false, appOnly: false, src: 'ai', photo: { thumb: toDataURL(el, 360, 0.8, true), design, shape: o.shape || 'round', cream: o.cream || an.cream, palette: an.palette, made: true }, at: Date.now() } }));
    navAfterSheet('/c', {});
    toast('이 사진과 비슷한 케이크를 만드는 가게를 찾았어요');
  } catch { toast('사진을 읽지 못했어요'); }
}

function SavedStores() {
  const st = useApp();
  const stores = getStores(st);
  const rows = rankStores(stores.filter((s) => st.favs.includes(s.id)), { loc: st.loc, radius: 9999, sort: 'near' });
  return (
    <div className="scroll pad with-tab" style={{ paddingTop: 4 }}>
      {rows.length === 0 && <Empty icon="heart">저장한 가게가 없어요.<br />가게 카드의 하트를 눌러 모아 보세요.<div style={{ marginTop: 14 }}><button className="btn sec sm" onClick={() => nav('/c', { replace: true })}>지도에서 가게 찾기</button></div></Empty>}
      {rows.map((r) => <StoreCard key={r.s.id} r={r} fav onFav={() => setState((x) => ({ ...x, favs: x.favs.filter((i) => i !== r.s.id) }))} onClick={() => nav(`/store/${r.s.id}`)} />)}
    </div>
  );
}
// 하트한 사진: 가게 사진(번호-장)과 예시 케이크(gallery id)를 저장한 순서대로
function SavedPhotos() {
  const st = useApp();
  const [likes, toggleLike] = useLike();
  const [view, setView] = useState(null);
  const stores = getStores(st);
  const shopById = useMemo(() => {
    const byNo = new Map(stores.filter((s) => s.no != null && !s.hidden).map((s) => [s.no, s]));
    const map = new Map();
    for (const g of SHOP_PHOTO_GROUPS) for (const p of g.photos) map.set(`${g.no}-${p.n}`, { ...p, id: `${g.no}-${p.n}`, shopName: g.name, store: byNo.get(g.no) || null });
    return map;
  }, [stores.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = likes.map((id) => shopById.get(id) || GALLERY.find((x) => x.id === id)).filter(Boolean);
  const photos = items.filter((x) => x.shopName);
  const gallery = items.filter((x) => !x.shopName);
  return (
    <div className="scroll with-tab" style={{ paddingTop: 8 }}>
      {items.length === 0 && <Empty icon="heart">저장한 사진이 없어요.<br />피드나 둘러보기에서 하트를 눌러 보세요.<div style={{ marginTop: 14 }}><button className="btn sec sm" onClick={() => nav('/c/posts')}>한 장씩 보기</button></div></Empty>}
      {photos.length > 0 && (
        <div className="masonry">
          {photos.map((p, i) => (
            <div key={p.id} className="mi" role="button" tabIndex={0} onClick={() => setView({ items: photos, i })}>
              <div className="im">
                <img decoding="async" src={p.thumb} alt={p.shopName} loading="lazy" />
                <button className="heart on" onClick={(e) => { e.stopPropagation(); toggleLike(p.id); }} aria-label="저장 빼기"><Icon n="heart" /></button>
              </div>
              {p.store ? <button className="mk" onClick={(e) => { e.stopPropagation(); nav(`/store/${p.store.id}`); }}>{p.shopName} ›</button> : <div className="t">{p.shopName}</div>}
            </div>
          ))}
        </div>
      )}
      {gallery.length > 0 && <div className="masonry">{gallery.map((it) => <Tile key={it.id} it={it} liked onLike={() => toggleLike(it.id)} />)}</div>}
      {view && <ShopPhotoViewer group={{ name: '', s: null, photos: view.items }} index={view.i} onClose={() => setView(null)} />}
    </div>
  );
}

// 케이크 사진 자세히: 큰 사진 · 그림판으로 고치기 · AI로 바꿔 보기 · 비슷한 케이크 · 이 케이크를 만드는 가게
// 관심 탭 예시 사진(id)과 내가 만든 사진(my-…) 둘 다 연다.
export function CakeDetail({ params }) {
  const st = useApp();
  const [likes, toggleLike] = useLike();
  const [going, setGoing] = useState(false);
  const [studio, setStudio] = useState(false);
  const [sketch, setSketch] = useState(false);
  const mine = params.id.startsWith('my-') ? (st.aiPics || []).find((p) => p.id === params.id) : null;
  const it = mine ? null : GALLERY.find((x) => x.id === params.id);
  useEffect(() => { document.querySelector('.cdet .scroll')?.scrollTo(0, 0); }, [params.id]);
  if (!it && !mine) return <div className="screen"><Header title="케이크" fallback="/c/saved" /><Empty icon="image">사진을 찾을 수 없어요.<br />내가 만든 사진은 마이 케이크에 최근 8장만 남아요.</Empty></div>;
  // 내가 만든 사진은 옵션(모양·색·디자인)으로 예시 사진 정보처럼 맞춘다
  const o = mine ? { d: mine.opts?.design || 'simple', sh: mine.opts?.shape || 'round', cr: mine.opts?.cream || 'white', st: mine.opts?.styles || [], tags: [], sz: mine.opts?.size || 'h1' } : it;
  const src = mine ? mine.src : imgL(it.id);
  const liked = it && likes.includes(it.id);
  const similar = GALLERY.filter((x) => x.id !== it?.id).map((x) => ({ it: x, sc: simScore({ ...o, tags: o.tags || [] }, x) })).sort((a, b) => b.sc - a.sc).slice(0, 14);
  const styles = (o.st || []).filter((x) => x !== 'custom');
  const ranked = rankStores(getStores(st), { loc: st.loc, radius: st.radius, find: styles.length ? { styles } : null });
  const near = (ranked.filter((r) => !r.partial).length ? ranked.filter((r) => !r.partial) : ranked).slice(0, 3);
  const cream = creamOf(o.cr);
  const optsFor = { design: o.d, shape: o.sh, cream: o.cr, size: o.sz, styles };
  // 이 사진을 '사진으로 찾기' 조건으로 넣는다 → 가게를 고르면 주문서에 모양·색·장식이 미리 채워짐
  const findStores = async () => { setGoing(true); await findWithPhoto(mine ? mine.src : imgS(it.id), optsFor); setGoing(false); };
  const share = async () => { if (mine) { toast('내가 만든 사진은 이 기기에만 있어요'); return; } const r = await shareText({ title: it.t, text: `${it.t} — 에이크 관심 케이크`, url: `${location.href.split('#')[0]}#/c/cake/${it.id}` }); if (r === 'copied') toast('링크를 복사했어요'); };
  const del = () => { if (confirm('이 사진을 지울까요?')) { removePic(mine.id); back('/c/orders?made=1'); toast('사진을 지웠어요'); } };
  const label = mine ? (mine.edited ? '그림판으로 고친 사진' : `AI 실사 사진 · ${{ gemini: '구글 제미나이', flux: '무료 AI (FLUX)', horde: '무료 대기열 AI' }[mine.engine] || 'AI'}`) : 'AI 예시 사진 · 실제 가게 작품이 아니에요';
  return (
    <div className="screen cdet">
      <div className="scroll">
        <div className="cimg" style={it ? { aspectRatio: `${it.w} / ${it.h}`, background: it.c } : undefined}>
          <img loading="lazy" decoding="async" src={src} alt={it ? it.t : '내가 만든 사진'} />
          <span className="ai">{label}</span>
          <div className="floatbar">
            <button onClick={() => back(mine ? '/c/orders?made=1' : '/c/saved')} aria-label="뒤로"><Icon n="back" /></button>
            <div className="row">
              {mine ? <button onClick={del} aria-label="지우기"><Icon n="trash" /></button> : <button onClick={share} aria-label="공유"><Icon n="share" /></button>}
              {it && <button className={liked ? 'on' : ''} onClick={() => toggleLike(it.id)} aria-label="관심"><Icon n="heart" fill={liked} /></button>}
            </div>
          </div>
        </div>
        <div className="chead">
          <h2>{it ? it.t : mine.edited ? '그림판으로 고친 사진' : 'AI 실사 사진'}</h2>
          {mine?.memo && <p className="small" style={{ margin: '4px 0 0', color: 'var(--ink2)' }}><Icon n="pen" size="sm" /> {mine.memo}</p>}
          <div className="spec"><span><i style={{ background: cream.hex }} />{cream.name}</span><span>{optName(SHAPES, o.sh)}</span><span>{designOf(o.d).name}</span>{it && <span>{sizeOf(it.sz).name} 크기</span>}{mine && <span>{ago(new Date(mine.at).toISOString())}</span>}</div>
          {it && <div className="hashes">{it.tags.slice(0, 6).map((t) => <button key={t} onClick={() => nav(`/c/saved?q=${encodeURIComponent(t)}`)}>#{t}</button>)}</div>}
        </div>
        <div className="pad" style={{ paddingTop: 16 }}>
          {mine && <button className="btn pri block" style={{ marginBottom: 8 }} onClick={() => { setState({ aiDraft: { id: mine.id, cat: mine.cat || null, src: mine.src, text: mine.text || '', request: '', opts: mine.opts, at: Date.now() } }); nav('/c/quote/new'); }}><Icon n="receipt" size="sm" />이 사진으로 견적 받기</button>}
          <button className={`btn ${mine ? 'line' : 'pri'} block`} onClick={findStores} disabled={going}><Icon n="map" size="sm" />이 케이크 만드는 가게 찾기</button>
          <div className="btns" style={{ marginTop: 8 }}>
            <button className="btn line sm" onClick={() => setSketch(true)}><Icon n="pen" size="sm" />그림판으로 고치기</button>
            <button className="btn line sm" onClick={() => setStudio(true)}><Icon n="sparkle" size="sm" />AI로 바꿔 보기</button>
          </div>
          <div className="xs muted center" style={{ marginTop: 8 }}>가게를 고르면 주문서에 이 디자인이 미리 채워져요. ‘AI로 바꿔 보기’에서 “체리 많이”처럼 바꿀 점을 적어 보세요.</div>
          {near.length > 0 && (<>
            <div className="sec-t"><h3>가까운 가게</h3><span className="more">{styles.length ? '이 스타일을 만드는 곳' : '내 주변'}</span></div>
            <div className="mini-stores">{near.map((r) => <StoreCard key={r.s.id} r={r} fav={st.favs.includes(r.s.id)} onFav={() => setState((x) => ({ ...x, favs: x.favs.includes(r.s.id) ? x.favs.filter((i) => i !== r.s.id) : [...x.favs, r.s.id] }))} onClick={() => nav(`/store/${r.s.id}`)} />)}</div>
          </>)}
          <div className="sec-t"><h3>비슷한 케이크</h3></div>
        </div>
        <div className="masonry">{similar.map(({ it: x }) => <Tile key={x.id} it={x} liked={likes.includes(x.id)} onLike={() => toggleLike(x.id)} />)}</div>
        <div style={{ height: 28 }} />
      </div>
      <AIStudio open={studio} onClose={() => setStudio(false)} input={mine ? mine.src : imgL(it.id)} opts={optsFor} onUse={(s2, p) => (p?.id?.startsWith('my-') ? navAfterSheet(`/c/cake/${p.id}`, {}) : findWithPhoto(s2, optsFor))} useLabel="이 사진 자세히 보기" />
      {sketch && <Portal><Sketch src={src} onClose={() => setSketch(false)} onSave={(out) => { const p = saveEdited(out, { opts: optsFor, from: mine?.id || it?.id }); toast('고친 사진을 저장했어요'); navAfterSheet(`/c/cake/${p.id}`, {}); }} /></Portal>}
    </div>
  );
}