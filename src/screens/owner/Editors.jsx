// 사장님 가게 편집 부품 (가게 등록 4단계와 '내 가게'에서 함께 사용)
// 가게 등록 4단계: 기본 정보 → 가격표·옵션 → 대표 케이크 → 운영·마감
// 각 단계는 꼭 필요한 칸만 먼저 보여 주고, 나머지는 [더 설정하기] 안에 접어 둔다.
import { useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { CakeView, Field, Toggle, Stepper, PriceInput, PhotoPick, toast, Seg } from '../../components/ui.jsx';
import { AiOrb } from '../../components/AiOrb.jsx';
import { useApp } from '../../lib/state.js';
import { getStores } from '../../lib/stores.js';
import { searchPlace, getGPS, reverseLabel } from '../../lib/geo.js';
import { aiReadMenu, ruleReadMenu, aiWriteIntro, ruleIntro } from '../../lib/ai.js';
import { loadImage, toDataURL } from '../../lib/image.js';
import { placePhotos, cakePhotos } from '../../lib/shopPhotos.js';
import { DOW, won } from '../../lib/util.js';
import { TEXT_POS, DEFAULT_TEXT_POS, ADDONS, sizesOf, PARKING } from '../../lib/shopMenu.js';
import { STYLES, SIZES, SHAPES, DESIGNS, FLAVORS, RICE_FLAVORS, TOPPINGS, EXTRAS, BENCH, CREAMS, FONTS, TEXT_COLORS, NOTICE_PRESETS, THEMES, QUICK_TEXTS } from '../../data/catalog.js';

const mid = (rg) => Math.round(((rg[0] + rg[1]) / 2) / 500) * 500;
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

function Row({ name, sub, value, onChange, on, onToggle }) {
  return (
    <div className="pricerow">
      {onToggle && <Toggle on={on} onChange={onToggle} label={name} />}
      <div className="nm" style={{ opacity: on === false ? 0.45 : 1 }}>{name}{sub && <small>{sub}</small>}</div>
      {on !== false && <PriceInput value={value} onChange={onChange} />}
    </div>
  );
}

// 이름 하나 적고 [추가] (맛 · 추가 옵션 직접 추가)
function AddName({ onAdd, placeholder, max = 12 }) {
  const [v, setV] = useState('');
  const go = () => { const n = v.trim(); if (!n) return; onAdd(n.slice(0, max)); setV(''); };
  return (
    <div className="pricerow">
      <input className="inp grow" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && go()} placeholder={placeholder} maxLength={max} />
      <button className="btn xs sec" onClick={go} disabled={!v.trim()}><Icon n="plus" size="sm" />추가</button>
    </div>
  );
}

// [더 설정하기]: 꼭 필요하지 않은 칸은 여기 안에 접어 둔다
export function More({ children, hint, label = '더 설정하기' }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="moreset">
      <button type="button" className={`morebtn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="grow"><b>{label}</b>{hint && !open && <small>{hint}</small>}</span><Icon n={open ? 'down' : 'right'} size="sm" />
      </button>
      {open && <div className="moreset-b fadeup">{children}</div>}
    </div>
  );
}

// 시간 칸 (30분 단위)
const HALF = Array.from({ length: 36 }, (_, i) => { const m = 360 + i * 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 ? '30' : '00'}`; });
function TimeRange({ a, b, onChange, label }) {
  const opts = (v) => (!v || HALF.includes(v) ? HALF : [...HALF, v].sort());
  return (
    <div className="row trange" role="group" aria-label={label}>
      <select className="inp grow" value={a || ''} onChange={(e) => onChange(e.target.value, b)} aria-label={`${label} 시작`}>{opts(a).map((h) => <option key={h}>{h}</option>)}</select>
      <span>~</span>
      <select className="inp grow" value={b || ''} onChange={(e) => onChange(a, e.target.value)} aria-label={`${label} 끝`}>{opts(b).map((h) => <option key={h}>{h}</option>)}</select>
    </div>
  );
}

// 팀이 모은 가게 사진 (가게 100곳: 목록 번호 no)
function useTeamPhotos(shop) {
  const st = useApp();
  return useMemo(() => {
    const seed = shop.no != null ? shop : getStores(st).find((x) => x.id === shop.id && x.no != null);
    return { place: seed ? placePhotos(seed) : [], cake: seed ? cakePhotos(seed) : [] };
  }, [shop.id, shop.no]); // eslint-disable-line react-hooks/exhaustive-deps
}
const readPhoto = async (file, max = 720) => { const el = await loadImage(file); return toDataURL(el, max, 0.8); };
const BAD_PHOTO = '이 사진은 열지 못했어요. 스크린샷이나 다른 사진으로 해 주세요';

// 가게 사진 (외부 · 내부): 사장님이 올린 사진이 먼저, 없으면 팀이 모은 사진
function ShopPhotos({ shop, set }) {
  const team = useTeamPhotos(shop).place;
  const put = async (k, file) => { try { set({ photos: { ...(shop.photos || {}), [k]: await readPhoto(file) } }); toast('사진을 넣었어요'); } catch { toast(BAD_PHOTO); } };
  return (
    <Field label="가게 사진" hint="손님이 가게를 찾아올 때 보는 사진이에요. 대표 케이크 사진은 3단계에서 넣어요.">
      <div className="shopph">
        {[['out', '가게 외부'], ['in', '가게 내부']].map(([k, nm]) => {
          const mine = shop.photos?.[k], t = team.find((p) => p.k === nm), src = mine || t?.thumb;
          return (
            <div key={k} className="shph">
              <div className="im">{src ? <img src={src} alt={nm} loading="lazy" /> : <Icon n="image" />}</div>
              <div className="cap"><b>{nm}</b>{!mine && t && <small>팀이 모은 사진</small>}</div>
              <PhotoPick onPick={(f) => put(k, f)} className="btn xs line block"><Icon n="camera" size="sm" />{src ? '바꾸기' : '올리기'}</PhotoPick>
            </div>
          );
        })}
      </div>
    </Field>
  );
}

// ── 1단계 · 기본 정보: 이름 · 주소 · 가게 사진 / [더 설정하기] 동네 · SNS · 소개 · 주차·대기 · 만드는 케이크
export function InfoEditor({ shop, set }) {
  const st = useApp();
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const pickLoc = (p) => { set({ lat: p.lat, lng: p.lng, addr: shop.addr || p.full || p.label, geo: 'exact' }); setRes(null); toast('가게 위치를 지도에 표시했어요'); };
  const writeIntro = async () => {
    if (!st.settings.claudeKey) { set({ intro: ruleIntro(shop) }); toast('예시 소개글을 넣었어요. 우리 가게에 맞게 고쳐 주세요'); return; }
    setBusy(true);
    try { set({ intro: await aiWriteIntro(st.settings.claudeKey, shop) }); toast('AI가 소개글을 썼어요'); } catch (e) { toast(e.message); set({ intro: ruleIntro(shop) }); }
    setBusy(false);
  };
  const pk = shop.parking || {};
  const setPk = (p) => set({ parking: { ...pk, ...p } });
  const toggleStyle = (id) => set({ styles: shop.styles.includes(id) ? shop.styles.filter((x) => x !== id) : [...shop.styles, id] });
  return (
    <div>
      <Field label="가게 이름"><input className="inp" value={shop.name} onChange={(e) => set({ name: e.target.value })} placeholder="예) 봄날케이크 공방" maxLength={24} /></Field>
      <Field label="주소" hint="손님 지도에 핀으로 표시돼요. 검색해서 고르면 위치가 맞춰져요.">
        <input className="inp" value={shop.addr} onChange={(e) => set({ addr: e.target.value })} placeholder="예) 수원시 영통구 월드컵로 206" />
        <div className="row" style={{ marginTop: 6 }}>
          <input className="inp grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="위치 검색 (가게 주변 역·건물)" onKeyDown={async (e) => { if (e.key === 'Enter') setRes(await searchPlace(q).catch(() => [])); }} />
          <button className="btn dark sm" style={{ minHeight: 48 }} onClick={async () => setRes(await searchPlace(q || shop.addr).catch(() => []))}>찾기</button>
          <button className="btn line sm" style={{ minHeight: 48 }} onClick={async () => { try { const p = await getGPS(); const label = await reverseLabel(p.lat, p.lng); pickLoc({ ...p, label: label || '현재 위치' }); } catch (e) { toast(e.message); } }} aria-label="현재 위치"><Icon n="gps" size="sm" /></button>
        </div>
        {res && <div className="card" style={{ padding: '0 12px', marginTop: 6 }}>{res.length === 0 ? <div className="small muted" style={{ padding: 10 }}>결과가 없어요</div> : res.map((p, i) => <button key={i} className="list-row" onClick={() => pickLoc(p)}><Icon n="pin" size="sm" /><div className="grow"><div className="t small">{p.label}</div><div className="s">{p.full}</div></div></button>)}</div>}
      </Field>
      <ShopPhotos shop={shop} set={set} />
      <More hint="동네 · 인스타·카카오 채널 · 가게 소개 · 주차·대기 공간 · 만드는 케이크">
        <div className="row">
          <Field label="동네(구)"><input className="inp" value={shop.gu} onChange={(e) => set({ gu: e.target.value })} placeholder="영통구" /></Field>
          <Field label="동"><input className="inp" value={shop.dong} onChange={(e) => set({ dong: e.target.value })} placeholder="원천동" /></Field>
        </div>
        <div className="row">
          <Field label="인스타그램"><input className="inp" value={shop.insta} onChange={(e) => set({ insta: e.target.value.replace(/^@/, '') })} placeholder="아이디" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></Field>
          <Field label="카카오톡 채널"><input className="inp" value={shop.kakao} onChange={(e) => set({ kakao: e.target.value })} placeholder="채널 이름" /></Field>
        </div>
        <div className="lbl row" style={{ gap: 8 }}><span className="grow">가게 소개</span><button className="btn xs sec" onClick={writeIntro} disabled={busy}>{busy ? <><AiOrb state="composing" size={20} />쓰는 중</> : <><Icon n="sparkle" size="sm" />{st.settings.claudeKey ? 'AI로 쓰기' : '예시 넣기'}</>}</button></div>
        <textarea className="inp" value={shop.intro || ''} onChange={(e) => set({ intro: e.target.value })} maxLength={120} placeholder="손님에게 보여 줄 한두 문장 소개" />
        <div className="lbl">주차 · 대기 공간</div>
        <div className="chips wrap">
          {PARKING.map(([k, nm]) => <button key={k} className={`chip sm ${pk.car === k ? 'on' : ''}`} onClick={() => setPk({ car: pk.car === k ? null : k })}>{nm}</button>)}
          <button className={`chip sm ${pk.wait ? 'on' : ''}`} onClick={() => setPk({ wait: !pk.wait })}>기다릴 자리 있음</button>
        </div>
        <input className="inp" style={{ marginTop: 6 }} value={pk.memo || ''} onChange={(e) => setPk({ memo: e.target.value })} placeholder="예) 건물 뒤 공영주차장 10분 무료" maxLength={40} />
        <div className="lbl">우리 가게가 만드는 케이크</div>
        <div className="chips wrap">{STYLES.map((s) => <button key={s.id} className={`chip ${shop.styles.includes(s.id) ? 'on' : ''}`} onClick={() => toggleStyle(s.id)}>{s.name}</button>)}</div>
      </More>
    </div>
  );
}

export function StylesEditor({ shop, set }) {
  const toggle = (id) => set({ styles: shop.styles.includes(id) ? shop.styles.filter((x) => x !== id) : [...shop.styles, id] });
  return (
    <div className="chips wrap">{STYLES.map((s) => <button key={s.id} className={`chip ${shop.styles.includes(s.id) ? 'on' : ''}`} onClick={() => toggle(s.id)}>{s.name}</button>)}</div>
  );
}

// 사이즈 직접 추가: 이름 · cm · 기본가
function AddSize({ onAdd }) {
  const [n, setN] = useState('');
  const [cm, setCm] = useState('');
  const [p, setP] = useState(null);
  const go = () => { const name = n.trim(); if (!name) return; onAdd({ name: name.slice(0, 10), cm: cm.replace(/[^\d]/g, '').slice(0, 3), price: p ?? 0 }); setN(''); setCm(''); setP(null); };
  return (
    <div className="addsize">
      <div className="row"><input className="inp grow" value={n} onChange={(e) => setN(e.target.value)} placeholder="사이즈 이름 (예: 도시락, 4호)" maxLength={10} /><input className="inp" style={{ width: 76, flex: 'none' }} inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value)} placeholder="cm" maxLength={3} /></div>
      <div className="row"><PriceInput value={p} onChange={setP} placeholder="기본가" /><button className="btn xs sec" style={{ flex: 'none' }} onClick={go} disabled={!n.trim()}><Icon n="plus" size="sm" />사이즈 추가</button></div>
    </div>
  );
}

// ── 2단계 · 가격표·옵션: 사이즈(추가·지우기)와 기본가 / [더 설정하기] 맛 · 크림 색 · 글자 수 · 문구 위치 · 추가 옵션 · 모양·디자인·토핑
export function MenuEditor({ shop, set }) {
  const st = useApp();
  const [busy, setBusy] = useState(false);
  const m = shop.menu;
  const setM = (k, id, v) => set({ menu: { ...m, [k]: { ...m[k], [id]: v } } });
  const sizesOn = sizesOf(shop, SIZES);
  const fillAvg = () => {
    const menu = JSON.parse(JSON.stringify(m));
    SIZES.forEach((z) => { if (menu.sizes[z.id] !== null) menu.sizes[z.id] = mid(BENCH[z.id]); });
    DESIGNS.forEach((d) => { if (d.id !== 'simple') menu.designs[d.id] = mid(d.add); });
    FLAVORS.forEach((f) => { menu.flavors[f.id] = mid(f.add); });
    TOPPINGS.forEach((t) => { menu.toppings[t.id] = mid(t.add); });
    EXTRAS.forEach((t) => { menu.extras[t.id] = mid(t.add); });
    SHAPES.forEach((s) => { if (s.id !== 'round') menu.shapes[s.id] = mid(s.add); });
    set({ menu });
    toast('수원 공개 가격 평균으로 채웠어요. 우리 가게 가격으로 고쳐 주세요');
  };
  const [kt, setKt] = useState(null); // 카톡 견적 글 붙여넣기 (null = 닫힘)
  // 읽은 결과를 가격표에 넣는다: 사이즈 · 모양 · 추가 옵션(이름이 같으면 기본 옵션, 아니면 직접 추가)
  const applyMenu = (r, from) => {
    const menu = JSON.parse(JSON.stringify(m));
    let n = 0;
    ['mini', 'h1', 'h2', 'h3'].forEach((k) => { if (r[k] > 0) { menu.sizes[k] = r[k]; n++; } });
    if (r.heart > 0) { menu.shapes.heart = r.heart; n++; }
    if (r.square > 0) { menu.shapes.square = r.square; n++; }
    const KNOWN = { tier2: /2\s*단/, sheet: /시트/, creamplus: /크림\s*추가/, candles: /초|캔들/ };
    const custom = [...(menu.customAddons || [])];
    let a = 0;
    for (const x of r.addons || []) {
      if (!x?.name || !(x.price > 0)) continue;
      const id = Object.keys(KNOWN).find((k) => ADDONS.some((d) => d.id === k) && KNOWN[k].test(x.name));
      if (id) menu.addons = { ...(menu.addons || {}), [id]: x.price };
      else if (!custom.some((c) => c.name === x.name)) custom.push({ id: newId('ca-'), name: x.name, price: x.price });
      a++;
    }
    menu.customAddons = custom;
    set({ menu, menuNotes: '' });
    toast(n + a ? `${from}에서 가격 ${n}개 · 추가 옵션 ${a}개를 채웠어요. 아래에서 확인해 주세요` : `${from}에서 가격을 찾지 못했어요. 예: "1호 38,000원"`, 4500);
  };
  const readMenu = async (file) => {
    if (!st.settings.claudeKey) { toast('사진 읽기는 내 계정 › 지도·AI 연결에서 AI 키를 넣으면 쓸 수 있어요. 글은 키 없이도 돼요'); return; }
    setBusy(true);
    try {
      const el = await loadImage(file);
      applyMenu(await aiReadMenu(st.settings.claudeKey, toDataURL(el, 1200, 0.85)), '사진');
      setKt(null);
    } catch (e) { toast(e.message || BAD_PHOTO); }
    setBusy(false);
  };
  const readText = async () => {
    const t = (kt || '').trim();
    if (t.length < 4) { toast('카톡 견적 글을 붙여 넣어 주세요'); return; }
    setBusy(true);
    try {
      if (st.settings.claudeKey) applyMenu(await aiReadMenu(st.settings.claudeKey, null, t), 'AI가 카톡 글');
      else applyMenu(ruleReadMenu(t), '카톡 글');
      setKt(null);
    } catch (e) { applyMenu(ruleReadMenu(t), '카톡 글'); toast(`AI 대신 기본 읽기로 채웠어요 (${e.message})`); setKt(null); }
    setBusy(false);
  };
  // 기본 사이즈 켜고 끄기 (하나는 남겨야 손님이 주문할 수 있다)
  const toggleSize = (id, on) => {
    if (!on && sizesOn.length <= 1) { toast('사이즈는 하나 이상 있어야 해요'); return; }
    setM('sizes', id, on ? mid(BENCH[id]) : null);
  };
  const custom = m.customSizes || [];
  const addons = m.addons || {};
  const customAddons = m.customAddons || [];
  return (
    <div>
      <button className="kpastebtn" onClick={() => setKt(kt == null ? '' : null)}>
        <span className="ic"><Icon n="chat" /></span>
        <span className="grow"><b>카톡 견적으로 한 번에 채우기</b><small>손님에게 보내던 견적 글이나 캡처를 넣으면 AI가 가격표·추가 옵션을 채워요</small></span>
        <Icon n={kt == null ? 'down' : 'up'} size="sm" />
      </button>
      {kt != null && (
        <div className="card pad" style={{ marginBottom: 10 }}>
          <textarea className="inp" rows={6} value={kt} onChange={(e) => setKt(e.target.value)} placeholder={'예)\n레터링 케이크 견적 안내드려요\n도시락 23,000원\n1호 38,000원 / 2호 45,000원\n하트 모양 +5,000원\n2단 +20,000원 · 초 추가 1,000원'} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <PhotoPick onPick={readMenu} className="btn line sm">{busy ? <AiOrb state="searching" size={20} /> : <Icon n="camera" size="sm" />}<span>캡처·가격표 사진</span></PhotoPick>
            <button className="btn pri sm grow" disabled={busy} onClick={readText}>{busy ? '읽는 중…' : '글로 채우기'}</button>
          </div>
          <p className="xs muted" style={{ margin: '8px 0 0' }}>계좌번호·전화번호 줄은 읽지 않아요. 채운 뒤 아래에서 꼭 확인해 주세요.</p>
        </div>
      )}
      <div className="fill2">
        <PhotoPick onPick={readMenu} className="btn sec sm">{busy ? <AiOrb state="searching" size={20} /> : <Icon n="camera" size="sm" />}<span>{busy ? '가격표를 읽는 중' : '가격표 사진으로 채우기'}</span></PhotoPick>
        <button className="btn line sm" onClick={fillAvg}><Icon n="wand" size="sm" /><span>평균 가격으로 채우기</span></button>
      </div>
      <div className="note pink" style={{ marginBottom: 10 }}>한 번만 정해 두면 모든 주문에 자동으로 적용돼요. 손님은 고를 때마다 예상 가격을 보게 돼요.</div>
      <div className="lbl">사이즈별 기본가 <span className="xs muted">끄면 손님 주문서에서 빠져요</span></div>
      <div className="card" style={{ padding: '0 12px' }}>
        {SIZES.map((z) => <Row key={z.id} name={z.name} sub={`${z.cm}cm · ${z.serves} · 수원 평균 ${(BENCH[z.id][0] / 10000).toFixed(1)}~${(BENCH[z.id][1] / 10000).toFixed(1)}만`} value={m.sizes[z.id]} on={m.sizes[z.id] !== null} onToggle={(v) => toggleSize(z.id, v)} onChange={(v) => setM('sizes', z.id, v ?? 0)} />)}
        {custom.map((c) => (
          <div key={c.id} className="pricerow">
            <div className="nm">{c.name}<small>{c.cm ? `${c.cm}cm · ` : ''}직접 추가한 사이즈</small></div>
            <PriceInput value={c.price} onChange={(v) => set({ menu: { ...m, customSizes: custom.map((x) => (x.id === c.id ? { ...x, price: v ?? 0 } : x)) } })} />
            <button className="btn xs ghost" aria-label={`${c.name} 지우기`} onClick={() => { if (sizesOn.length <= 1) { toast('사이즈는 하나 이상 있어야 해요'); return; } set({ menu: { ...m, customSizes: custom.filter((x) => x.id !== c.id) } }); }}><Icon n="trash" size="sm" /></button>
          </div>
        ))}
        <AddSize onAdd={(z) => { set({ menu: { ...m, customSizes: [...custom, { id: newId('cs-'), ...z }] } }); toast(`‘${z.name}’ 사이즈를 추가했어요`); }} />
      </div>
      {shop.menuNotes && <div className="note" style={{ marginTop: 8 }}>가격표에서 읽은 추가 옵션: {shop.menuNotes}</div>}
      <More hint="맛 · 크림 색 · 문구 글자 수 · 문구 위치 · 추가 옵션(2단·시트 변경·크림·초) · 모양·디자인·토핑">
        {/* 시트 맛 (11/29 준희 추가): 맛마다 켜고 끄기 + 직접 추가 · 값은 추가금 */}
        <div className="lbl">시트 맛 <span className="xs muted">끄면 손님 주문서에 안 보여요 · 없는 맛은 직접 추가</span></div>
        <div className="card" style={{ padding: '0 12px' }}>
          {(shop.styles.includes('rice') ? RICE_FLAVORS : FLAVORS).map((f) => <Row key={f.id} name={f.name} sub={f.add[1] > 0 ? '추가금' : '기본 맛'} value={m.flavors?.[f.id] ?? 0} on={!m.flavorOff?.[f.id]} onToggle={(v) => set({ menu: { ...m, flavorOff: { ...(m.flavorOff || {}), [f.id]: !v } } })} onChange={(v) => setM('flavors', f.id, v ?? 0)} />)}
          {(m.customFlavors || []).map((c) => (
            <div key={c.id} className="pricerow">
              <div className="nm">{c.name}<small>직접 추가한 맛 · 추가금</small></div>
              <PriceInput value={m.flavors?.[c.id] ?? 0} onChange={(v) => setM('flavors', c.id, v ?? 0)} />
              <button className="btn xs ghost" aria-label={`${c.name} 빼기`} onClick={() => set({ menu: { ...m, customFlavors: m.customFlavors.filter((x) => x.id !== c.id) } })}><Icon n="trash" size="sm" /></button>
            </div>
          ))}
          <AddName placeholder="맛 이름 (예: 말차, 흑임자)" onAdd={(name) => { const id = newId('cf_'); set({ menu: { ...m, customFlavors: [...(m.customFlavors || []), { id, name }], flavors: { ...(m.flavors || {}), [id]: 0 } } }); toast(`‘${name}’ 맛을 추가했어요`); }} />
        </div>
        {/* 크림 색: 켜 둔 색만 손님이 골라요 + 톤별 추가금 */}
        <div className="lbl">크림 색 <span className="xs muted">끄면 손님 주문서에 안 보여요</span></div>
        <div className="chips wrap">{CREAMS.map((c) => { const off = !!m.creamOff?.[c.id]; return <button key={c.id} className={`chip sm creamchip ${off ? '' : 'on'}`} aria-pressed={!off} onClick={() => set({ menu: { ...m, creamOff: { ...(m.creamOff || {}), [c.id]: !off } } })}><i style={{ background: c.hex }} />{c.name}</button>; })}</div>
        <div className="card" style={{ padding: '0 12px', marginTop: 8 }}>
          <Row name="파스텔 톤 추가금" sub="베이비핑크·민트·라벤더 등" value={m.creams.pastel} onChange={(v) => setM('creams', 'pastel', v ?? 0)} />
          <Row name="진한 톤 추가금" sub="진핑크·코코아·네이비" value={m.creams.deep} onChange={(v) => setM('creams', 'deep', v ?? 0)} />
        </div>
        {/* 문구 글자 수 상한 (가게마다) */}
        <div className="lbl">문구 글자 수 상한 <span className="xs muted">넘으면 손님에게 알려 주고 긴 문구 추가금</span></div>
        <div className="card" style={{ padding: '0 12px' }}>
          {sizesOn.map((z) => (
            <div key={z.id} className="pricerow"><div className="nm">{z.name}<small>기본 {z.limit || 15}자</small></div>
              <Stepper value={m.textLimit?.[z.id] ?? (z.limit || 15)} min={2} max={40} fmt={(v) => `${v}자`} onChange={(v) => set({ menu: { ...m, textLimit: { ...(m.textLimit || {}), [z.id]: v } } })} /></div>
          ))}
          <Row name="긴 문구 추가금" sub="글자 수 상한을 넘을 때" value={m.longText} onChange={(v) => set({ menu: { ...m, longText: v ?? 0 } })} />
        </div>
        {/* 문구 위치: 켜 둔 위치만 손님이 고름 · 값은 추가금 */}
        <div className="lbl">문구 위치 <span className="xs muted">켜 둔 곳만 손님이 골라요 · 값은 추가금</span></div>
        <div className="card" style={{ padding: '0 12px' }}>
          {TEXT_POS.map((p) => { const tp = m.textPos || DEFAULT_TEXT_POS; return <Row key={p.id} name={p.name} value={tp[p.id] ?? 0} on={tp[p.id] != null} onToggle={(v) => set({ menu: { ...m, textPos: { ...tp, [p.id]: v ? 0 : null } } })} onChange={(v) => set({ menu: { ...m, textPos: { ...tp, [p.id]: v ?? 0 } } })} />; })}
        </div>
        {/* 추가 옵션: 손님 주문서 [+ 옵션 더 보기] */}
        <div className="lbl">추가 옵션 <span className="xs muted">손님 주문서 ‘옵션 더 보기’에 보여요</span></div>
        <div className="card" style={{ padding: '0 12px' }}>
          {ADDONS.map((a) => <Row key={a.id} name={a.name} value={addons[a.id] ?? a.def} on={addons[a.id] !== null} onToggle={(v) => set({ menu: { ...m, addons: { ...addons, [a.id]: v ? a.def : null } } })} onChange={(v) => set({ menu: { ...m, addons: { ...addons, [a.id]: v ?? 0 } } })} />)}
          {customAddons.map((c) => (
            <div key={c.id} className="pricerow">
              <div className="nm">{c.name}<small>직접 추가한 옵션</small></div>
              <PriceInput value={c.price ?? 0} onChange={(v) => set({ menu: { ...m, customAddons: customAddons.map((x) => (x.id === c.id ? { ...x, price: v ?? 0 } : x)) } })} />
              <button className="btn xs ghost" aria-label={`${c.name} 빼기`} onClick={() => set({ menu: { ...m, customAddons: customAddons.filter((x) => x.id !== c.id) } })}><Icon n="trash" size="sm" /></button>
            </div>
          ))}
          <AddName placeholder="옵션 이름 (예: 금박, 생화 추가)" onAdd={(name) => { set({ menu: { ...m, customAddons: [...customAddons, { id: newId('ca_'), name, price: 0 }] } }); toast(`‘${name}’ 옵션을 추가했어요. 가격을 넣어 주세요`); }} />
        </div>
        <div className="lbl">모양 추가금</div>
        <div className="card" style={{ padding: '0 12px' }}>{SHAPES.filter((s) => s.id !== 'round').map((s) => <Row key={s.id} name={s.name} value={m.shapes[s.id]} onChange={(v) => setM('shapes', s.id, v ?? 0)} />)}</div>
        <div className="lbl">디자인 추가금 <span className="xs muted">끄면 손님에게 '확인 필요'로 보여요</span></div>
        <div className="card" style={{ padding: '0 12px' }}>{DESIGNS.filter((d) => d.id !== 'simple').map((d) => <Row key={d.id} name={d.name} sub={d.desc} value={m.designs[d.id]} on={m.designs[d.id] !== null && m.designs[d.id] !== undefined} onToggle={(v) => setM('designs', d.id, v ? mid(d.add) : null)} onChange={(v) => setM('designs', d.id, v ?? 0)} />)}</div>
        <div className="lbl">토핑·장식</div>
        <div className="card" style={{ padding: '0 12px' }}>{TOPPINGS.map((t) => <Row key={t.id} name={t.name} sub={t.desc} value={m.toppings[t.id]} onChange={(v) => setM('toppings', t.id, v ?? 0)} />)}</div>
        <div className="lbl">함께 받기</div>
        <div className="card" style={{ padding: '0 12px' }}>{EXTRAS.map((t) => <Row key={t.id} name={t.name} value={m.extras[t.id]} onChange={(v) => setM('extras', t.id, v ?? 0)} />)}</div>
      </More>
    </div>
  );
}

// ── 3단계 · 대표 케이크: 사진 · 이름 · 가격 · 설명(+사이즈) 여러 개 / [+ 일반 케이크도 등록]
// 손님 주문서 맨 위와 가게 화면에 보이고, 누르면 그 케이크로 주문서가 시작된다. 일반 케이크는 사이즈와 픽업만 고르면 주문.
function SigCard({ g, sizes, team, onChange, onDel }) {
  const [pick, setPick] = useState(false);
  const plain = g.kind === 'plain';
  const put = async (file) => { try { onChange({ src: await readPhoto(file, 640) }); } catch { toast(BAD_PHOTO); } };
  return (
    <div className="card sigedit">
      <div className="se-top">
        <div className="im">{g.src ? <img src={g.src} alt="" loading="lazy" /> : <Icon n="cake" />}</div>
        <div className="se-f">
          <input className="inp" value={g.name} onChange={(e) => onChange({ name: e.target.value })} placeholder={plain ? '이름 (예: 딸기 생크림)' : '이름 (예: 하트 레터링)'} maxLength={20} aria-label="케이크 이름" />
          <div className="row" style={{ gap: 6 }}>
            <PriceInput value={g.price} onChange={(v) => onChange({ price: v })} placeholder="가격" />
            <select className="inp" value={g.size || ''} onChange={(e) => onChange({ size: e.target.value })} aria-label="사이즈">{sizes.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
          </div>
        </div>
      </div>
      {plain && (
        <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
          <span className="small b" style={{ flex: 'none' }}>조각 1개</span>
          <PriceInput value={g.slicePrice} onChange={(v) => onChange({ slicePrice: v })} placeholder="조각 가격 (안 팔면 비워 두기)" />
        </div>
      )}
      {!plain && <input className="inp" style={{ marginTop: 8 }} value={g.desc || ''} onChange={(e) => onChange({ desc: e.target.value })} placeholder="설명 (예: 원하는 문구를 하트 안에 써 드려요)" maxLength={40} aria-label="설명" />}
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <PhotoPick onPick={put} className="btn xs line"><Icon n="camera" size="sm" />{g.src ? '사진 바꾸기' : '사진 올리기'}</PhotoPick>
        {team.length > 0 && <button className={`btn xs ${pick ? 'dark' : 'line'}`} onClick={() => setPick(!pick)}><Icon n="image" size="sm" />가게 사진에서</button>}
        <span className="grow" />
        <button className="btn xs ghost" onClick={onDel} aria-label={`${g.name || '케이크'} 지우기`}><Icon n="trash" size="sm" /></button>
      </div>
      {pick && <div className="sigpick">{team.map((p) => <button key={p.n} className={g.src === p.url ? 'on' : ''} onClick={() => { onChange({ src: p.url }); setPick(false); }}><img src={p.thumb} alt="" loading="lazy" /></button>)}</div>}
    </div>
  );
}
export function SigEditor({ shop, set }) {
  const list = shop.signature || [];
  const sizes = sizesOf(shop, SIZES);
  const team = useTeamPhotos(shop).cake;
  const upd = (id, p) => set({ signature: list.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const add = (kind) => { const first = !list.some((x) => (x.kind || 'lettering') === kind); set({ signature: [...list, { id: newId('sg'), kind, name: '', price: null, size: sizes.find((z) => z.id === 'h1')?.id || sizes[0]?.id || 'h1', src: first && team[0] ? team[0].url : null, desc: '' }] }); };
  const del = (id) => set({ signature: list.filter((x) => x.id !== id) });
  const group = (kind) => list.filter((x) => (x.kind || 'lettering') === kind);
  return (
    <div>
      <div className="note pink" style={{ marginBottom: 6 }}>등록한 케이크는 손님 주문서 맨 위와 가게 화면에 보여요. 손님이 누르면 그 케이크로 주문서가 시작돼요.</div>
      <div className="lbl">레터링·주문 케이크 <span className="xs muted">문구·옵션을 골라 주문해요</span></div>
      {group('lettering').map((g) => <SigCard key={g.id} g={g} sizes={sizes} team={team} onChange={(p) => upd(g.id, p)} onDel={() => del(g.id)} />)}
      <button className="btn line block" onClick={() => add('lettering')}><Icon n="plus" size="sm" />대표 케이크 추가</button>
      <div className="lbl">일반 케이크 <span className="xs muted">레터링 없이 파는 케이크 · 손님은 사이즈와 픽업만 골라요</span></div>
      {group('plain').map((g) => <SigCard key={g.id} g={g} sizes={sizes} team={team} onChange={(p) => upd(g.id, p)} onDel={() => del(g.id)} />)}
      <button className="btn sec block" onClick={() => add('plain')}><Icon n="plus" size="sm" />일반 케이크도 등록</button>
      {list.some((x) => !x.name?.trim()) && <div className="xs muted" style={{ marginTop: 8 }}>이름이 없는 케이크는 손님에게 보이지 않아요.</div>}
    </div>
  );
}

// ── 4단계 · 운영·마감: 영업시간 · 무인 픽업 시간 · 상담 가능 시간 · 쉬는 요일 · 주문 마감 · 하루 최대 주문 수
//    [더 설정하기] 임시 휴무일 · 픽업 시간 단위 · 예약금 · 성수기 날짜 · 자동 확정
export function OpsEditor({ shop, set }) {
  const o = shop.ops;
  const setO = (p) => set({ ops: { ...o, ...p } });
  const hours = Array.from({ length: 16 }, (_, i) => `${String(7 + i).padStart(2, '0')}:00`);
  const [hd, setHd] = useState('');
  const [pk, setPk] = useState('');
  const peaks = o.peakDates || [];
  const holidays = o.holidays || [];
  const addPeak = (days) => { const add = days.filter((d) => d && !peaks.includes(d)); if (add.length) { setO({ peakDates: [...peaks, ...add].sort() }); setPk(''); toast(`성수기 ${add.length}일을 넣었어요`); } };
  return (
    <div>
      <div className="lbl">영업시간 <span className="xs muted">이 시간 안에서 손님이 픽업 시간을 골라요</span></div>
      <TimeRange label="영업시간" a={o.pickupStart} b={o.pickupEnd} onChange={(a, b) => setO({ pickupStart: a, pickupEnd: b })} />
      <div className="lbl">무인 픽업 시간 <span className="xs muted">사장님 없이 찾아가는 시간 (있을 때만)</span></div>
      <div className="card pad">
        <div className="row"><span className="grow b small">무인 픽업 받기</span><Toggle on={!!o.selfOn} onChange={(v) => setO({ selfOn: v, selfStart: o.selfStart || '20:00', selfEnd: o.selfEnd || '23:00' })} label="무인 픽업" /></div>
        {o.selfOn && <div style={{ marginTop: 8 }}><TimeRange label="무인 픽업 시간" a={o.selfStart} b={o.selfEnd} onChange={(a, b) => setO({ selfStart: a, selfEnd: b })} /></div>}
      </div>
      <div className="lbl">상담 가능 시간 <span className="xs muted">대화방에서 답할 수 있는 시간</span></div>
      <TimeRange label="상담 가능 시간" a={o.talkStart || o.pickupStart} b={o.talkEnd || o.pickupEnd} onChange={(a, b) => setO({ talkStart: a, talkEnd: b })} />
      <div className="lbl">쉬는 요일</div>
      <div className="chips wrap">{DOW.map((d, i) => <button key={i} className={`chip ${o.closedDays.includes(i) ? 'on' : ''}`} onClick={() => setO({ closedDays: o.closedDays.includes(i) ? o.closedDays.filter((x) => x !== i) : [...o.closedDays, i] })}>{d}</button>)}</div>
      <div className="lbl">주문 마감</div>
      <div className="card pad">
        <div className="row"><span className="grow b small">당일 주문 받기</span><Toggle on={o.sameDay} onChange={(v) => setO({ sameDay: v })} label="당일 주문" /></div>
        {o.sameDay ? (
          <div className="row" style={{ marginTop: 10 }}><span className="grow small">당일 주문 마감 시각</span><select className="inp" style={{ width: 120 }} value={o.cutoff} onChange={(e) => setO({ cutoff: e.target.value })}>{hours.map((h) => <option key={h}>{h}</option>)}</select></div>
        ) : (
          <div className="row" style={{ marginTop: 10 }}><span className="grow small">픽업 며칠 전까지 주문받을까요?</span><Stepper value={o.leadDays} min={1} max={14} onChange={(v) => setO({ leadDays: v })} fmt={(v) => `${v}일 전`} /></div>
        )}
      </div>
      <div className="lbl">하루에 받을 주문 수</div>
      <div className="card pad row"><span className="grow small">이 수가 차면 그날은 ‘마감’으로 보여요</span><Stepper value={o.dailyMax} min={1} max={50} onChange={(v) => setO({ dailyMax: v })} fmt={(v) => `${v}건`} /></div>
      <More hint="임시 휴무일 · 픽업 시간 단위 · 예약금 · 성수기 날짜 · 자동 확정">
        <div className="lbl">임시 휴무일</div>
        <div className="row"><input type="date" className="inp grow" value={hd} onChange={(e) => setHd(e.target.value)} /><button className="btn dark sm" style={{ minHeight: 48 }} onClick={() => { if (hd && !holidays.includes(hd)) { setO({ holidays: [...holidays, hd].sort() }); setHd(''); } }}>추가</button></div>
        {holidays.length > 0 && <div className="chips wrap" style={{ marginTop: 6 }}>{holidays.map((h) => <button key={h} className="chip sm soft on" onClick={() => setO({ holidays: holidays.filter((x) => x !== h) })}>{h} <Icon n="close" /></button>)}</div>}
        <div className="lbl">픽업 시간 단위</div>
        <Seg value={o.slotMin} onChange={(v) => setO({ slotMin: v })} items={[[30, '30분 단위'], [60, '1시간 단위']]} />
        <div className="lbl">예약금</div>
        <Seg value={o.deposit} onChange={(v) => setO({ deposit: v })} items={[[0, '없음'], [30, '30%'], [50, '50%'], [100, '전액']]} />
        <div className="xs muted" style={{ marginTop: 6 }}>지금은 앱에서 실제 결제가 되지 않아요. 손님에게는 예시 계좌가 보여요.</div>
        <div className="lbl">성수기 날짜 <span className="tag pink" style={{ marginLeft: 4 }}>노쇼 막기</span></div>
        <div className="card pad">
          <div className="xs muted">고른 날은 <b>예약금 100%</b> · <b>주문 변경 불가</b> · 아래 주문 수만 받아요. 손님 주문서에 ‘성수기’ 표시가 나와요.</div>
          <div className="row" style={{ marginTop: 8 }}><input type="date" className="inp grow" value={pk} onChange={(e) => setPk(e.target.value)} /><button className="btn dark sm" style={{ minHeight: 48 }} onClick={() => addPeak([pk])}>추가</button></div>
          <div className="chips wrap" style={{ marginTop: 6 }}>
            {PEAK_PRESETS.map(([name, days]) => <button key={name} className="chip sm" onClick={() => addPeak(days())}><Icon n="plus" />{name}</button>)}
          </div>
          {peaks.length > 0 && <div className="chips wrap" style={{ marginTop: 6 }}>{peaks.map((h) => <button key={h} className="chip sm soft on" onClick={() => setO({ peakDates: peaks.filter((x) => x !== h) })}>{h} <Icon n="close" /></button>)}</div>}
          <div className="row" style={{ marginTop: 10 }}><span className="grow small">성수기 하루 최대 주문</span><Stepper value={o.peakMax || o.dailyMax} min={1} max={60} onChange={(v) => setO({ peakMax: v })} fmt={(v) => `${v}건`} /></div>
        </div>
        <div className="lbl">자동 확정 (선택)</div>
        <div className="card pad">
          <div className="row"><span className="grow b small">가격표 안 주문은 자동 확정</span><Toggle on={!!o.autoConfirm} onChange={(v) => setO({ autoConfirm: v })} label="자동 확정" /></div>
          <div className="xs muted" style={{ marginTop: 6 }}>기본은 꺼져 있어요. 손님에게는 ‘예상가’만 보이고, <b>최종 금액은 사장님이 주문을 받을 때 정해요.</b> 켜 두면 가격표에 있는 옵션만 고르고 날짜·문구 길이가 규칙 안이며 요청사항이 없는 주문은 바로 확정돼요.</div>
        </div>
      </More>
    </div>
  );
}
// 성수기 빠른 추가 (올해 기준, 지난 날이면 내년)
const md = (m, d) => { const t = new Date(); let y = t.getFullYear(); if (new Date(y, m - 1, d) < new Date(t.getFullYear(), t.getMonth(), t.getDate())) y++; return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
const PEAK_PRESETS = [['크리스마스 12/23~25', () => [md(12, 23), md(12, 24), md(12, 25)]], ['연말 12/30~31', () => [md(12, 30), md(12, 31)]], ['밸런타인 2/13~14', () => [md(2, 13), md(2, 14)]], ['어버이날 5/7~8', () => [md(5, 7), md(5, 8)]], ['스승의 날 5/14~15', () => [md(5, 14), md(5, 15)]]];

export function LookEditor({ shop, set }) {
  const st = useApp();
  const [busy, setBusy] = useState(false);
  const h = shop.hero;
  const setH = (p) => set({ hero: { ...h, ...p } });
  const writeIntro = async () => {
    if (!st.settings.claudeKey) { set({ intro: ruleIntro(shop) }); toast('예시 소개글을 넣었어요. AI 키를 넣으면 AI가 써 줘요'); return; }
    setBusy(true);
    try { set({ intro: await aiWriteIntro(st.settings.claudeKey, shop) }); toast('AI가 소개글을 썼어요'); } catch (e) { toast(e.message); set({ intro: ruleIntro(shop) }); }
    setBusy(false);
  };
  return (
    <div>
      <div className="lbl">대표 색</div>
      <div className="swatches">{THEMES.map((c) => <button key={c} className={`sw ${shop.theme.color === c ? 'on' : ''}`} onClick={() => set({ theme: { ...shop.theme, color: c } })}><i style={{ background: c }} /></button>)}</div>
      <div className="lbl">배경 무늬</div>
      <Seg value={shop.theme.banner} onChange={(v) => set({ theme: { ...shop.theme, banner: v } })} items={[['dots', '도트'], ['stripe', '스트라이프'], ['plain', '단색']]} />
      <div className="lbl">대표 케이크 (가게 첫 화면)</div>
      <div className="card" style={{ overflow: 'hidden' }}>
        <CakeView o={h} fancy style={{ height: 170, background: `${shop.theme.color}22` }} />
        <div className="pad" style={{ paddingTop: 10 }}>
          <input className="inp" value={h.text} onChange={(e) => setH({ text: e.target.value })} placeholder="케이크 문구" maxLength={14} />
          <div className="chips" style={{ marginTop: 8 }}>{QUICK_TEXTS.slice(0, 5).map((t) => <button key={t} className="chip sm" onClick={() => setH({ text: t })}>{t}</button>)}</div>
          <div className="chips" style={{ marginTop: 8 }}>{SHAPES.map((s) => <button key={s.id} className={`chip sm soft ${h.shape === s.id ? 'on' : ''}`} onClick={() => setH({ shape: s.id })}>{s.name}</button>)}{DESIGNS.map((d) => <button key={d.id} className={`chip sm soft ${h.design === d.id ? 'on' : ''}`} onClick={() => setH({ design: d.id })}>{d.name}</button>)}</div>
          <div className="swatches" style={{ marginTop: 10 }}>{CREAMS.map((c) => <button key={c.id} className={`sw ${h.cream === c.id ? 'on' : ''}`} style={{ width: 44 }} onClick={() => setH({ cream: c.id })}><i style={{ background: c.hex, width: 28, height: 28 }} /></button>)}</div>
          <div className="chips" style={{ marginTop: 8 }}>{FONTS.map((f) => <button key={f.id} className={`chip sm soft ${h.font === f.id ? 'on' : ''}`} style={{ fontFamily: f.css }} onClick={() => setH({ font: f.id })}>{f.name}</button>)}{TEXT_COLORS.map((c) => <button key={c.id} className={`chip sm soft ${h.textColor === c.id ? 'on' : ''}`} onClick={() => setH({ textColor: c.id })}><i style={{ width: 12, height: 12, borderRadius: 6, background: c.hex, border: '1px solid #0002' }} /></button>)}</div>
        </div>
      </div>
      <div className="lbl">가게 소개 <button className="btn xs sec" onClick={writeIntro} disabled={busy}>{busy ? <><AiOrb state="composing" size={20} />쓰는 중</> : <><Icon n="sparkle" size="sm" />{st.settings.claudeKey ? 'AI로 쓰기' : '예시 넣기'}</>}</button></div>
      <textarea className="inp" value={shop.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={120} placeholder="손님에게 보여 줄 한두 문장 소개" />
    </div>
  );
}

export function NoticeEditor({ shop, set }) {
  const [txt, setTxt] = useState('');
  const [fq, setFq] = useState({ q: '', a: '' });
  const toggle = (n) => set({ notices: shop.notices.includes(n) ? shop.notices.filter((x) => x !== n) : [...shop.notices, n] });
  return (
    <div>
      <div className="small muted" style={{ marginBottom: 8 }}>손님이 주문서를 보내기 전에 꼭 확인하고 체크하는 안내예요. (변경·취소 규정, 저작권, 보관 방법 등)</div>
      {[...new Set([...NOTICE_PRESETS, ...shop.notices])].map((n) => <label key={n} className="check"><input type="checkbox" checked={shop.notices.includes(n)} onChange={() => toggle(n)} />{n}</label>)}
      <div className="row" style={{ marginTop: 8 }}><input className="inp grow" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="직접 추가 (예: 주차가 어려워요)" /><button className="btn dark sm" style={{ minHeight: 48 }} onClick={() => { if (txt.trim()) { set({ notices: [...shop.notices, txt.trim()] }); setTxt(''); } }}>추가</button></div>
      <div className="lbl" style={{ marginTop: 20 }}>자주 묻는 질문</div>
      {shop.faq.map((f, i) => <div key={i} className="card pad" style={{ marginBottom: 6 }}><div className="row"><b className="grow small">Q. {f.q}</b><button className="btn xs ghost" onClick={() => set({ faq: shop.faq.filter((_, k) => k !== i) })}>삭제</button></div><div className="small muted">A. {f.a}</div></div>)}
      <input className="inp" value={fq.q} onChange={(e) => setFq({ ...fq, q: e.target.value })} placeholder="질문 (예: 당일 주문 되나요?)" style={{ marginBottom: 6 }} />
      <div className="row"><input className="inp grow" value={fq.a} onChange={(e) => setFq({ ...fq, a: e.target.value })} placeholder="답변" /><button className="btn dark sm" style={{ minHeight: 48 }} onClick={() => { if (fq.q.trim() && fq.a.trim()) { set({ faq: [...shop.faq, { q: fq.q.trim(), a: fq.a.trim() }] }); setFq({ q: '', a: '' }); } }}>추가</button></div>
    </div>
  );
}

export function PortfolioEditor({ shop, set }) {
  const add = async (file) => {
    try {
      const el = await loadImage(file);
      const src = toDataURL(el, 560, 0.8, true);
      set({ portfolio: [{ id: 'p' + Date.now(), src, caption: '새 작품' }, ...shop.portfolio].slice(0, 12) });
      toast('작품 사진을 올렸어요');
    } catch { toast('사진을 읽지 못했어요'); }
  };
  return (
    <div>
      <div className="small muted" style={{ marginBottom: 10 }}>실제 작품 사진을 올리면 손님 화면 “이 가게 작품”에 보여요. 손님이 같은 디자인으로 바로 주문할 수 있어요. (최대 12장 · 이 기기에 저장)</div>
      <PhotoPick onPick={add} className="btn pri block"><Icon n="image" size="sm" /> 작품 사진 올리기</PhotoPick>
      <div className="opts c3" style={{ marginTop: 12 }}>
        {shop.portfolio.map((p, i) => (
          <div key={p.id} className="opt" style={{ padding: 6 }}>
            <div className="thumb">{p.src ? <img loading="lazy" decoding="async" src={p.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <CakeView o={p.design} />}</div>
            <input className="inp" style={{ padding: '6px 8px', fontSize: 12.5 }} value={p.caption} onChange={(e) => set({ portfolio: shop.portfolio.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)) })} />
            <button className="btn xs ghost block" style={{ marginTop: 4 }} onClick={() => set({ portfolio: shop.portfolio.filter((_, k) => k !== i) })}>삭제</button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FormEditor({ shop, set }) {
  const f = shop.form || {};
  const setF = (p) => set({ form: { ...f, ...p } });
  const items = [
    ['fontChoice', '글씨체 고르기', '손님이 6가지 글씨체 중에 골라요'],
    ['refPhoto', '참고 사진 첨부', '원하는 디자인 사진을 받아요'],
    ['allergy', '알레르기 칸', '알레르기 메모를 받아요'],
    ['extras', '초·토퍼·보냉백', '함께 받을 물건을 고르게 해요'],
    ['plateText', '판 문구', '케이크 판에 쓰는 문구'],
  ];
  return (
    <div>
      <div className="small muted" style={{ marginBottom: 8 }}>주문서 순서는 모든 가게가 같아요(디자인 → 크기 → 날짜 → 맛 → 문구 → 장식 → 요청). 받을 항목만 켜고 끄세요.</div>
      <div className="card" style={{ padding: '0 14px' }}>
        {items.map(([k, t, s]) => <div key={k} className="list-row"><div className="grow"><div className="t">{t}</div><div className="s">{s}</div></div><Toggle on={f[k] !== false} onChange={(v) => setF({ [k]: v })} /></div>)}
      </div>
      <div className="lbl">사이즈별 문구 글자 수 (권장)</div>
      <div className="card pad small">{SIZES.map((z) => <div key={z.id} className="kv"><span>{z.name}</span><b>{z.limit}자</b></div>)}</div>
    </div>
  );
}

// 가게 준비도 (똑톡의 '주문서 설정 100% 완료'처럼)
export function readiness(shop) {
  const items = [
    ['info', '기본 정보', !!(shop.name && shop.addr)],
    ['menu', '가격표', Object.values(shop.menu.sizes).some((v) => v != null && v > 0)],
    ['sig', '대표 케이크', (shop.signature || []).some((x) => x?.name)],
    ['ops', '운영·마감', !!shop.ops],
    ['notice', '안내사항', shop.notices.length > 0],
    ['portfolio', '작품 사진', shop.portfolio.length >= 3],
  ];
  return { items, pct: Math.round((items.filter((x) => x[2]).length / items.length) * 100) };
}
