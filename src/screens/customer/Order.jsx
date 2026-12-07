// 주문서 (11/23 UI): 두 단계로 간단하게
//  1/2 가게 대표 디자인을 고르거나, 원하는 사진을 올린다 (사진은 AI 실사·그림판으로 다듬을 수 있어요)
//  2/2 사이즈 · 시트 맛 · 레터링 문구 · 픽업 날짜·시간 · 요청사항 → 요청서 보내기 (주문 확인 창 없이 바로 보내고, 완료 화면에서 요약을 보여 줌)
//  예전 7단계 항목(크림 색·글씨·장식·알레르기·판 문구)은 '더 꾸미기(선택)'에, 이름·연락처·안내사항·선물은 맨 아래에 그대로 있다.
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { CakeView, Header, toast, PhotoPick, Empty, Toggle, Portal, Stepper } from '../../components/ui.jsx';
import AIStudio from '../../components/AIStudio.jsx';
import PickupCalendar from '../../components/PickupCalendar.jsx';
import { flavorsOf, textLimitOf, textPosOf, addonsOf, sizesOf, sigsOf } from '../../lib/shopMenu.js';
import TextPos from '../../components/TextPos.jsx';
import Sketch from '../../components/Sketch.jsx';
import { fitImage, saveEdited } from '../../lib/imagegen.js';
import { useApp, setState } from '../../lib/state.js';
import { nav, queryOf } from '../../lib/router.js';
import { getStores, dayStatus, slotsOf, canOrderInApp, isPeak } from '../../lib/stores.js';
import { estimate } from '../../lib/price.js';
import { createOrder } from '../../lib/orders.js';
import { photoToOptions, aiAnalyzePhoto } from '../../lib/ai.js';
import { loadImage, toDataURL, analyzeImage } from '../../lib/image.js';
import { cakeSVG } from '../../lib/cake.js';
import { storeDesigns, designLabel } from '../../lib/designs.js';
import { makeCatOf } from '../../data/makeCats.js';
import { won, wonKo, today, addDays, ymd, DOW, textLen } from '../../lib/util.js';
import { SIZES, FLAVORS, RICE_FLAVORS, CREAMS, CREAM_ADD, TEXT_COLORS, FONTS, TOPPINGS, EXTRAS, QUICK_TEXTS, SIZE_MULT, sizeOf, optName, designOf, textColorOf } from '../../data/catalog.js';

// 앱 시안(그림)을 사진 파일로 — AI 실사·그림판의 바탕으로 쓴다 (문구는 그림판에서 예쁜 글씨로 따로 얹음)
async function sianPng(view) {
  const svg = cakeSVG({ ...view, text: '' }, { uid: 'sx', fancy: true }).replace('<svg ', '<svg width="900" height="750" ');
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('시안을 그림으로 바꾸지 못했어요')); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
  const c = document.createElement('canvas'); c.width = 900; c.height = 750;
  c.getContext('2d').drawImage(im, 0, 0, 900, 750);
  return c.toDataURL('image/jpeg', 0.9);
}

function addOf(store, kind, id, base, size) {
  const m = SIZE_MULT[size] ?? 1;
  const known = store.menu?.[kind]?.[id];
  if (known != null) return [known, known, true];
  if (!base) return [0, 0, false];
  const sc = kind === 'designs' ? id !== 'photo' : kind === 'flavors' || base.scale;
  return [Math.round((base[0] * (sc ? m : 1)) / 500) * 500, Math.round((base[1] * (sc ? m : 1)) / 500) * 500, false];
}
const plus = (a, b) => (b === 0 ? '' : a === b ? ` +${a % 1000 ? (a / 1000).toFixed(1) : a / 1000}천` : ` +${Math.round(a / 1000)}~${Math.round(b / 1000)}천`);

function initialOrder(store, from, photo, ai) {
  const sizes = store.menu ? SIZES.filter((z) => store.menu.sizes?.[z.id] != null).map((z) => z.id) : SIZES.map((z) => z.id);
  const rice = store.styles?.includes('rice') && !store.styles?.includes('lettering');
  const o = {
    shape: 'round', size: sizes.includes('h1') ? 'h1' : sizes[0] || 'h1', design: 'simple', cream: 'white', flavor: flavorsOf(store, rice)[0]?.id || (rice ? 'baek' : 'vanilla'), flavorName: flavorsOf(store, rice)[0]?.custom ? flavorsOf(store, rice)[0].name : undefined,
    text: '', noText: false, font: 'jua', textColor: 'berry', toppings: [], extras: [], date: null, time: null,
    request: '', allergy: '', refPhoto: null, plateText: '', variant: 0, pickId: null, pickName: null,
  };
  if (ai) { // AI로 만든 케이크: 그 이미지가 주문서 가운데에 · 문구·요청도 그대로
    Object.assign(o, { refPhoto: ai.src, text: ai.text || '', request: ai.request || '', design: makeCatOf(ai.cat)?.design || 'simple', pickName: 'AI로 만든 케이크', _ai: true });
    // AI 만들 때 고른 옵션(모양·크기·크림·글씨·장식)도 주문서에 그대로 → 예상 금액에도 반영
    const ao = ai.opts;
    if (ao) Object.assign(o, { shape: ao.shape || o.shape, size: sizes.includes(ao.size) ? ao.size : o.size, cream: ao.cream || o.cream, textColor: ao.textColor || o.textColor, font: ['jua', 'pen', 'gaegu', 'gowun'].includes(ao.font) ? ao.font : o.font, toppings: ao.toppings || [], extras: [ao.candle && 'candle', ao.plateText?.trim() && 'plate'].filter(Boolean), plateText: (ao.plateText || '').trim() });
    // 12/06: AI 만들기에서 고른 문구 위치(주문서와 같은 칩)도 그대로
    if (ao?.textPos) Object.assign(o, { textPos: ao.textPos, textSpot: ao.textSpot || null, textSize: ao.textSize || null, textShape: ao.textShape || null });
  } else if (from) Object.assign(o, from, { date: null, time: null, pickName: from.pickName || `지난 주문 · ${designOf(from.design).name}` });
  else if (photo && Date.now() - (photo.at || 0) < 6 * 3600e3) {
    Object.assign(o, { design: photo.design || o.design, shape: photo.shape || o.shape, cream: photo.cream || o.cream, refPhoto: photo.thumb || null }, photoToOptions(photo.ai));
    o._fromPhoto = true;
  }
  if (!o.textWhere) o.textWhere = o.plateText ? (o.noText || !o.text ? 'plate' : 'both') : 'cake';
  if (o.textWhere === 'plate') o.noText = false; // 화면에서는 '판에만'으로 보여 준다
  return o;
}
// 대표 디자인 고르기: 디자인 모양·색만 가져오고, 문구·날짜는 손님 것 그대로
const applyPick = (o, d) => {
  const { text, date, time, caption, ...look } = d.design || d.opt || {}; // eslint-disable-line no-unused-vars
  return { ...o, ...look, pickId: d.id, pickName: d.name, refPhoto: null, _fromPhoto: false, kind: null, plainPrice: null, slices: 0, sliceEach: null };
};
// 사장님이 등록한 대표 케이크 고르기 (레터링·주문 케이크 = 옵션 고르기 시작 · 일반 케이크 = 사이즈·픽업만)
const applySig = (o, g, sizes) => ({
  ...o, pickId: null, pickName: g.name, refPhoto: g.src || null, sigId: g.id, _fromPhoto: false,
  size: sizes.some((z) => z.id === g.size) ? g.size : o.size,
  slices: 0, sliceEach: null,
  ...(g.kind === 'plain' ? { kind: 'plain', plainPrice: g.price ?? null, noText: true, text: '' } : { kind: null, plainPrice: null }),
});
// 화면에서 고른 '케이크에만 / 판에만 / 둘 다'를 주문 값으로 (판 문구는 '판 문구' 추가 항목)
function effective(o, plateOk) {
  if (o.kind === 'plain') return { ...o, noText: true, text: '', plateText: '', extras: (o.extras || []).filter((x) => x !== 'plate') };
  const where = plateOk ? o.textWhere || 'cake' : 'cake';
  const noText = o.noText || where === 'plate';
  const plate = !o.noText && where !== 'cake' && (o.plateText || '').trim();
  const extras = (o.extras || []).filter((x) => x !== 'plate');
  return { ...o, noText, text: where === 'plate' ? '' : o.text, plateText: plate ? o.plateText.trim() : '', extras: plate ? [...extras, 'plate'] : extras };
}

export default function OrderForm({ params, path }) {
  const st = useApp();
  const store = useMemo(() => getStores(st).find((s) => s.id === params.id), [st.shop, st.found, params.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = queryOf(path);
  const from = useMemo(() => {
    // 다시 주문(?again=주문번호): 지난 주문의 옵션 + 참고 사진 · 날짜·시간은 비운다
    const past = q.get('again') && st.orders.find((x) => x.id === q.get('again') && x.storeId === params.id);
    if (past?.o) { const { date, time, textOk, ...d } = past.o; return { ...d, refPhoto: past.imgs?.ref || d.refPhoto || null }; } // eslint-disable-line no-unused-vars
    try { return q.get('from') ? JSON.parse(q.get('from')) : null; } catch { return null; }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pickQ = q.get('pick');
  const photoQ = st.find?.photo ? { ...st.find.photo, at: st.find.at } : null;
  const aiQ = q.get('ai') && st.aiDraft ? st.aiDraft : null;
  const designs = useMemo(() => storeDesigns(store), [store]);
  const [o, setO] = useState(() => {
    if (!store) return null;
    const base = initialOrder(store, from, photoQ, aiQ);
    const g = q.get('sig') && sigsOf(store).find((x) => x.id === q.get('sig'));
    if (g) return applySig(base, g, sizesOf(store, SIZES));
    const d = pickQ && storeDesigns(store).find((x) => x.id === pickQ);
    return d ? applyPick(base, d) : base;
  });
  // 처음에 사진을 넣고(사진으로 찾기 · AI로 만들기) 이 가게에 왔으면 디자인 고르기는 건너뛰고 바로 2단계
  const [step, setStep] = useState(() => (from || o?._ai || o?._fromPhoto || o?.sigId || (pickQ && o?.pickId) ? 2 : 1));
  const [more, setMore] = useState(false);
  const [cal, setCal] = useState(false); // 픽업 달력 펼침 (11/29 준희 추가)
  // 레터링 주문 (11/29 준희 추가): 피드에서 고른 케이크 그대로 만들고 문구만 바꾼다 · 커스텀 주문은 지금처럼 다 바꿀 수 있음
  const [letter, setLetter] = useState(() => queryOf(path).get('mode') === 'lettering' && !!o?.pickId);
  const [studio, setStudio] = useState(null); // AI 실사 창 { inputs }
  const [sketchSrc, setSketchSrc] = useState(null); // 그림판 바탕
  const [name, setName] = useState(st.me?.name || '');
  const [phone, setPhone] = useState(st.me?.phone || '');
  const [okNotice, setOkNotice] = useState(false);
  const [gift, setGift] = useState(false);
  const [to, setTo] = useState('');
  const [gmsg, setGmsg] = useState('');
  const scroller = useRef(null);
  useEffect(() => { if (o?._fromPhoto) toast('찾을 때 넣은 사진을 주문서에 넣었어요. 가게 디자인으로 바꾸려면 ‘바꾸기’를 눌러 주세요', 3500); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [step]);
  const form = store?.form || {};
  const plateOk = form.extras !== false && form.plateText !== false;
  const est = useMemo(() => (store && o ? estimate(store, effective(o, plateOk)) : null), [store, o, plateOk]);
  if (!store || !o) return <div className="screen"><Header title="주문서" fallback="/c" /><Empty icon="search">가게를 찾을 수 없어요.</Empty></div>;
  const set = (patch) => setO((x) => ({ ...x, ...patch }));
  const toggleIn = (key, id) => setO((x) => ({ ...x, [key]: (x[key] || []).includes(id) ? x[key].filter((i) => i !== id) : [...(x[key] || []), id] }));
  const rice = store.styles?.includes('rice') && !store.styles?.includes('lettering');
  const flavors = flavorsOf(store, rice); // 가게가 켜 둔 맛 + 직접 추가한 맛
  const sizesOK = sizesOf(store, SIZES); // 가게가 켜 둔 사이즈 + 직접 추가한 사이즈
  const addons = addonsOf(store);
  const sigs = sigsOf(store);
  const plain = o.kind === 'plain';
  const where = plateOk ? o.textWhere || 'cake' : 'cake';
  const wantCake = !plain && where !== 'plate', wantPlate = !plain && where !== 'cake';
  const sizePrice = (z) => store.menu?.sizes?.[z.id] ?? z.price ?? null;
  const pickSize = (z) => {
    if (!plain) { set({ size: z.id }); return; }
    const g = sigs.find((x) => x.id === o.sigId);
    const a = g && sizePrice(sizesOK.find((y) => y.id === g.size) || {}), b = sizePrice(z);
    set({ size: z.id, plainPrice: g?.price != null ? g.price + (a != null && b != null ? b - a : 0) : o.plainPrice });
  };
  const lim = textLimitOf(store, o.size); // 가게가 정한 글자 수 상한
  const posList = textPosOf(store);
  const tl = textLen(o.text);
  const days = Array.from({ length: 21 }, (_, i) => { const d = addDays(today(), i); const key = ymd(d); return { key, d, i, ds: dayStatus(store, key, st.orders) }; });
  const times = slotsOf(store).filter((t) => { if (o.date !== ymd(today())) return true; const now = new Date(); const [h, m] = t.split(':').map(Number); return h * 60 + m > now.getHours() * 60 + now.getMinutes() + 120; });
  const view = { ...o, text: o.noText ? '' : o.text, photo: o.design === 'photo' ? o.refPhoto : undefined };
  const inApp = canOrderInApp(store);
  const sel = o.pickId || (o.refPhoto ? 'photo' : null);
  const pick = o.pickId ? designs.find((d) => d.id === o.pickId) : null;
  const pickSrc = pick?.src || (!o.pickId ? o.refPhoto : null);
  const needNotice = (store.notices || []).length > 0;
  const phoneOK = !inApp || /^01\d-?\d{3,4}-?\d{4}$/.test(phone.replace(/\s/g, ''));

  // 사진: 첨부 → (키가 있으면) AI가 읽고 비슷하게 채움 / AI 실사·그림판 결과도 같은 자리로
  const choosePhoto = (patch) => set({ ...patch, pickId: null, pickName: null });
  const photoFill = async (file) => {
    try {
      const el = await loadImage(file);
      const an = analyzeImage(el);
      let patch = { refPhoto: toDataURL(el, 480, 0.82, true), design: an.design, cream: an.cream };
      if (st.settings.claudeKey) {
        toast('AI가 사진을 읽는 중…', 2500);
        try { const r = await aiAnalyzePhoto(st.settings.claudeKey, toDataURL(el, 900, 0.85)); if (r.is_cake) patch = { ...patch, ...photoToOptions(r) }; } catch (e) { toast(e.message); }
      }
      choosePhoto(patch);
      toast('사진을 올렸어요. 사장님이 보고 견적을 줘요');
    } catch (e) { toast(e.message || '사진을 읽지 못했어요'); }
  };
  const putRef = async (src) => {
    try { choosePhoto({ refPhoto: await fitImage(src, { max: 560, q: 0.82 }) }); toast('이 사진으로 주문서를 채웠어요. 사장님께 함께 보내져요', 3200); }
    catch { toast('사진을 넣지 못했어요'); }
  };
  const sketchTexts = !o.noText && o.text ? [{ t: o.text, font: o.font, color: textColorOf(o.textColor).hex }] : [];
  const openStudio = async () => {
    let sian = null;
    try { sian = await sianPng(view); } catch { /* 시안 없이 */ }
    setStudio({ inputs: [o.refPhoto && { id: 'ref', label: '내 참고 사진', src: o.refPhoto }, sian && { id: 'sian', label: '앱 시안', src: sian }].filter(Boolean) });
  };
  const openSketch = async () => {
    let src = o.refPhoto;
    if (!src) { try { src = await sianPng(view); } catch (e) { toast(e.message); return; } }
    setSketchSrc(src);
  };

  // 2단계: 빠진 것 → 버튼이 알려 주고 누르면 그 자리로
  const need = [
    [!plain && wantCake && !(o.noText || tl > 0), '케이크 문구', 'f-text'],
    [!plain && wantPlate && !o.noText && !(o.plateText || '').trim(), '판 문구', 'f-text'],
    [!(o.date && o.time), '픽업 날짜·시간', 'f-pick'],
    [!plain && designOf(o.design).needPhoto && !o.refPhoto, '인쇄할 사진', 'f-req'],
    [!name.trim(), '이름', 'f-me'],
    [!phoneOK, '연락처', 'f-me'],
    [needNotice && !okNotice, '안내사항 확인', 'f-notice'],
    [gift && !to.trim(), '받는 분', 'f-gift'],
  ].filter((x) => x[0]);
  const goNeed = () => document.getElementById(need[0][2])?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const send = () => {
    setState({ me: { name: name.trim(), phone: phone.trim() } });
    const { _fromPhoto, _ai, ...oo } = effective(o, plateOk); // eslint-disable-line no-unused-vars
    // 가게 사진을 골랐으면 그 사진을 주문서 사진으로 함께 (사장님이 바로 알아보게)
    const withPic0 = pick?.shopPhoto && !oo.refPhoto ? { ...oo, refPhoto: pick.src } : oo;
    // 화면에서 고른(또는 기본으로 보인) 문구 위치를 그대로 저장
    const tp = posList.some((p) => p.id === o.textPos) ? o.textPos : posList[0]?.id;
    const withPic = { ...withPic0, ...(tp && !withPic0.noText ? { textPos: tp } : {}), ...(letter ? { orderType: 'lettering' } : plain ? { orderType: 'plain' } : {}) };
    const order = createOrder(store, withPic, { name: name.trim(), phone: phone.trim() }, gift ? { to: to.trim(), msg: gmsg.trim(), from: name.trim() } : null);
    nav(`/done/${order.id}`, { replace: true });
  };

  return (
    <div className="screen ordf">
      <Header title={`${store.name} 주문서`} fallback={`/store/${store.id}`} onBack={step === 2 && !o._ai ? () => setStep(1) : undefined} right={<span className="steptag">{step}/2</span>} />
      {step === 1 ? (
        <div className="scroll pad" ref={scroller} style={{ paddingBottom: 110 }}>
          <h2 className="otitle">어떤 케이크로 할까요?</h2>
          <p className="olead">가게 대표 케이크를 고르거나, 원하는 사진을 올려 주세요.</p>
          {sigs.length > 0 && (<>
            {[['lettering', '레터링 · 주문 케이크'], ['plain', '일반 케이크']].map(([k, nm]) => {
              const list = sigs.filter((g) => (g.kind === 'plain') === (k === 'plain'));
              return list.length > 0 && (
                <div key={k} className="sigsec">
                  <div className="flbl" style={{ marginTop: 6 }}>{nm}{k === 'plain' && <span className="xs muted" style={{ fontWeight: 500 }}> · 사이즈와 픽업만 고르면 돼요</span>}</div>
                  <div className="sigrow">
                    {list.map((g) => (
                      <button key={g.id} className={`sigcard ${o.sigId === g.id ? 'on' : ''}`} onClick={() => { setO((x) => applySig(x, g, sizesOK)); setStep(2); }}>
                        <span className="im">{g.src ? <img src={g.src} alt="" loading="lazy" decoding="async" /> : <Icon n="cake" />}</span>
                        <b>{g.name}</b>
                        {g.price != null && <small>{won(g.price)}{g.kind !== 'plain' ? '~' : ''}</small>}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="flbl">디자인 고르기 · 사진 올리기</div>
          </>)}
          <div className="dgrid">
            {/* 원하는 사진으로 */}
            <div className={`dcard ${sel === 'photo' ? 'on' : ''}`}>
              {o.refPhoto ? (
                <button className="im" onClick={() => choosePhoto({})} aria-label="이 사진으로 주문"><img loading="lazy" decoding="async" src={o.refPhoto} alt="" />{sel === 'photo' && <span className="ck"><Icon n="check" size="sm" /></span>}</button>
              ) : (
                <PhotoPick onPick={photoFill} className="im up"><span className="pl"><Icon n="plus" /></span><b>사진 올리기</b></PhotoPick>
              )}
              <div className="dt"><b>원하는 사진으로</b><small>사장님이 보고 견적 줘요</small></div>
              {o.refPhoto && (
                <div className="dtools">
                  <PhotoPick onPick={photoFill} className="chip sm">바꾸기</PhotoPick>
                  <button className="chip sm" onClick={openStudio}><Icon n="wand" size="sm" />AI 실사</button>
                  <button className="chip sm" onClick={openSketch}><Icon n="pen" size="sm" />그림판</button>
                </div>
              )}
            </div>
            {/* 가게 대표 디자인 */}
            {designs.map((d) => (
              <button key={d.id} className={`dcard ${sel === d.id ? 'on' : ''}`} onClick={() => setO((x) => applyPick(x, d))}>
                <div className="im">{d.src ? <img decoding="async" src={d.thumb || d.src} alt="" loading="lazy" /> : <CakeView o={d.design} />}{sel === d.id && <span className="ck"><Icon n="check" size="sm" /></span>}</div>
                <div className="dt"><b>{d.name}</b><small>{designLabel(d)}</small></div>
              </button>
            ))}
          </div>
          {designs[0]?.gen && <div className="xs muted" style={{ marginTop: 10 }}>아직 가게가 대표 디자인을 올리지 않아서, 가게 스타일로 그린 예시예요. 실물은 조금 달라요.</div>}
          {designs.some((d) => d.sample) && <div className="xs muted" style={{ marginTop: 10 }}>‘예시 주문 넣어 보기’로 넣은 예시 사진이에요. 사장님이 작품 사진을 올리면 바뀌어요.</div>}
          {!sel && o.pickName && <div className="note" style={{ marginTop: 10 }}>{o.pickName}</div>}
        </div>
      ) : (
        <div className="scroll pad" ref={scroller} style={{ paddingBottom: 110 }}>
          {o._ai ? (
            <div className="aihero"><img loading="lazy" decoding="async" src={o.refPhoto} alt="AI로 만든 케이크" /><small>AI로 만든 케이크 · 이 이미지가 사장님께 함께 가요</small></div>
          ) : (
          <div className="picked">
            <div className="pth">{pickSrc ? <img loading="lazy" decoding="async" src={pickSrc} alt="" /> : <CakeView o={view} />}</div>
            <div className="grow" style={{ minWidth: 0 }}>
              <small>{o.sigId ? (plain ? '일반 케이크' : '대표 케이크') : o.pickId ? '고른 디자인' : o.pickName ? '다시 주문' : '내 사진으로'}</small>
              <b>{o.pickName || '원하는 사진'}</b>
              <span>{sizeOf(o.size).name}{plain ? '' : ` · ${optName(flavors, o.flavor)}`}</span>
            </div>
            {!letter && <button className="btn xs line" onClick={() => setStep(1)}>바꾸기</button>}
          </div>
          )}
          {letter && <div className="letnote"><b>레터링 주문</b><span>사진 속 케이크 그대로 만들고, 문구만 바꿔요.</span><button onClick={() => setLetter(false)}>커스텀으로 바꾸기</button></div>}
          {plain && <div className="letnote"><b>일반 케이크</b><span>사이즈와 픽업만 고르면 주문돼요.</span></div>}
          {plain && (() => {
            // 12/07: 일반 케이크 추가 옵션 — 조각 케이크 (사장님이 정한 조각 가격, 없으면 6,000원으로 보여 주고 사장님이 확정)
            const g = sigs.find((x) => x.id === o.sigId);
            const each = g?.slicePrice ?? 6000;
            const n = o.slices || 0;
            return (<>
              <div className="flbl">추가 옵션</div>
              <div className="slicerow">
                <span className="grow"><b>조각 케이크 추가</b><small>{won(each)} · 1조각{g?.slicePrice == null ? ' (예상 · 사장님이 확정)' : ''}</small></span>
                <Stepper value={n} min={0} max={20} onChange={(v) => set({ slices: v, sliceEach: each })} fmt={(v) => `${v}조각`} />
              </div>
            </>);
          })()}

          {(!letter || plain) && (<>
          <div className="flbl">사이즈</div>
          <div className="g4">
            {sizesOK.map((z) => <button key={z.id} className={`opt2 ${o.size === z.id ? 'on' : ''}`} onClick={() => pickSize(z)}>{z.name}<small>{z.cm ? `${z.cm}cm` : z.price != null ? won(z.price) : ''}</small></button>)}
          </div>
          </>)}
          {!letter && !plain && (<>
          <div className="flbl">{rice ? '설기 맛' : '시트 맛'}</div>
          <div className="chips wrap">{flavors.map((f) => { const [a, b] = f.add[1] === 0 && store.menu?.flavors?.[f.id] == null ? [0, 0] : addOf(store, 'flavors', f.id, f.add, o.size); return <button key={f.id} className={`chip ${o.flavor === f.id ? 'on' : ''}`} onClick={() => set({ flavor: f.id, flavorName: f.custom ? f.name : undefined })}>{f.name}{plus(a, b)}</button>; })}</div>
          </>)}

          {!plain && (<>
          <div className="flbl" id="f-text">문구</div>
          {plateOk && !o.noText && (
            <div className="txwhere" role="radiogroup" aria-label="문구를 어디에 쓸까요">
              {[['cake', '케이크에만'], ['plate', '판에만'], ['both', '둘 다']].map(([k, nm]) => <button key={k} type="button" role="radio" aria-checked={where === k} className={where === k ? 'on' : ''} onClick={() => set({ textWhere: k })}>{nm}</button>)}
            </div>
          )}
          {wantCake && !o.noText && (<>
            <div className="flbl row" style={{ marginTop: 8 }}><span className="grow">케이크 문구</span><span className={`cnt2 ${tl > lim ? 'over' : ''}`}>{tl}/{lim}</span></div>
            <input className="inp" maxLength={40} value={o.text} placeholder="예) 다희야 생일 축하해" onChange={(e) => set({ text: e.target.value, noText: false, textOk: null })} />
            {tl === 0 && <div className="chips" style={{ marginTop: 8 }}>{QUICK_TEXTS.slice(0, 6).map((t) => <button key={t} className="chip sm" onClick={() => set({ text: t, noText: false })}>{t}</button>)}</div>}
            {tl > 0 && <div className="spell">한 글자씩 확인: <b>{[...o.text].map((c) => (c === ' ' ? '␣' : c)).join(' ')}</b>{tl > lim && <div style={{ color: 'var(--warn)', fontWeight: 700, marginTop: 4 }}>권장 {lim}자를 넘었어요. 글씨가 작아질 수 있어 사장님이 확인해요.</div>}
              {/* 손님이 확인하면 종이 주문서 문구 옆에 '손님 확인' 도장이 찍힌다 */}
              <button className={`spellok ${o.textOk ? 'on' : ''}`} onClick={() => set({ textOk: o.textOk ? null : new Date().toISOString() })}>{o.textOk ? <><Icon n="check" size="sm" />문구 확인 완료 · 사장님 주문서에 도장이 찍혀요</> : '한 글자씩 맞는지 확인했어요'}</button></div>}
            {posList.length > 0 && (<>
              <div className="flbl" style={{ marginTop: 14 }}>문구 위치</div>
              <TextPos value={o} list={posList} onChange={set} />
            </>)}
          </>)}
          {wantPlate && !o.noText && (<>
            <div className="flbl row" style={{ marginTop: 12 }}><span className="grow">판 문구 <span className="xs muted" style={{ fontWeight: 500 }}>(케이크 아래 판에 써요{store.menu?.extras?.plate ? ` · +${won(store.menu.extras.plate)}` : ''})</span></span><span className="cnt2">{(o.plateText || '').length}/24</span></div>
            <input className="inp" maxLength={24} value={o.plateText || ''} placeholder="예) 우리 예진공주의 생일 from. 친구들" onChange={(e) => set({ plateText: e.target.value })} />
          </>)}
          <label className="check" style={{ marginTop: 4 }}><input type="checkbox" checked={o.noText} onChange={(e) => set({ noText: e.target.checked })} />문구 없이 주문할게요</label>
          </>)}

          <div className="flbl row" id="f-pick">픽업<button type="button" className={`pcal-btn ${cal ? 'on' : ''}`} onClick={() => setCal(!cal)}><Icon n="calendar" size="sm" />{cal ? '달력 접기' : '달력으로 보기'}</button></div>
          <div className="dayrow">
            {days.map(({ key, d, i, ds }) => (
              <button key={key} disabled={!ds.ok} className={`dchip ${o.date === key ? 'on' : ''}`} onClick={() => set({ date: key, time: null })}>
                <small>{i === 0 ? '오늘' : i === 1 ? '내일' : DOW[d.getDay()]}</small><b>{d.getMonth() + 1}/{d.getDate()}</b>
                {!ds.ok ? <em>{ds.code === 'closed' ? '휴무' : ds.code === 'full' ? '마감' : ''}</em> : ds.peak ? <em className="peak">성수기</em> : null}
              </button>
            ))}
          </div>
          {cal && <PickupCalendar store={store} orders={st.orders} value={o.date} onPick={(key) => set({ date: key, time: null })} />}
          {o.date && isPeak(store, o.date) && <div className="peaknote"><span className="tag pink">성수기</span><span>이 날은 <b>예약금 100%</b>이고 <b>주문 변경이 어려워요</b>.</span></div>}
          {o.date ? (times.length ? <div className="g4" style={{ marginTop: 8 }}>{times.map((t) => <button key={t} className={`opt2 ${o.time === t ? 'on' : ''}`} onClick={() => set({ time: t })}>{t}</button>)}</div>
            : <div className="small muted" style={{ marginTop: 8 }}>이 날은 고를 수 있는 시간이 없어요. 다른 날을 골라 주세요.</div>)
            : <div className="xs muted" style={{ marginTop: 6 }}>{store.ops ? (store.ops.sameDay ? `당일은 ${store.ops.cutoff}까지 주문돼요.` : `픽업 ${store.ops.leadDays}일 전까지 주문할 수 있어요.`) : '이 가게 마감 규칙은 공개 정보 기준(보통 2일 전)이라 사장님이 다시 확인해요.'}</div>}

          <div className="flbl" id="f-req">요청사항 <span className="xs muted" style={{ fontWeight: 500 }}>(선택)</span></div>
          <textarea className="inp" maxLength={200} value={o.request} onChange={(e) => set({ request: e.target.value })} placeholder="예) 글씨는 조금 크게, 하트는 왼쪽 위에 작게" />
          {!o._ai && (form.refPhoto !== false || designOf(o.design).needPhoto) && (
            <div className="row" style={{ marginTop: 8 }}>
              {o.refPhoto && <img loading="lazy" decoding="async" src={o.refPhoto} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover' }} />}
              <PhotoPick onPick={async (f) => { try { const el = await loadImage(f); set({ refPhoto: toDataURL(el, 480, 0.82, true) }); } catch { toast('사진을 읽지 못했어요'); } }} className="btn line sm"><Icon n="image" size="sm" />{o.refPhoto ? '사진 바꾸기' : designOf(o.design).needPhoto ? '인쇄할 사진 첨부 (필수)' : '참고 사진 첨부'}</PhotoPick>
              {o.refPhoto && <button className="btn ghost sm" onClick={() => set({ refPhoto: null })}>빼기</button>}
            </div>
          )}
          {form.allergy !== false && <input className="inp" style={{ marginTop: 8 }} maxLength={60} value={o.allergy} onChange={(e) => set({ allergy: e.target.value })} placeholder="알레르기가 있으면 적어 주세요 (예: 견과류)" />}

          {/* 예전 주문서의 세부 항목은 접어 둔다 */}
          <button className="morebtn" style={letter || plain ? { display: 'none' } : undefined} onClick={() => setMore(!more)}>
            <span className="grow"><b>{more ? '− 옵션 접기' : '+ 옵션 더 보기'}</b> <span className="xs muted">2단 · 시트 변경 · 크림 추가 · 초 추가 · 크림 색 · 장식</span></span><Icon n={more ? 'down' : 'right'} size="sm" />
          </button>
          {more && !letter && !plain && (
            <div className="fadeup">
              {addons.length > 0 && <><div className="flbl">추가 옵션</div><div className="chips wrap">{addons.map((x) => <button key={x.id} className={`chip ${(o.addons || []).includes(x.id) ? 'on' : ''}`} onClick={() => toggleIn('addons', x.id)}>{x.name}{x.price ? ` +${won(x.price)}` : ''}</button>)}</div></>}
              <div className="flbl">겉 크림 색</div>
              <div className="swatches">{CREAMS.filter((c) => !store.menu?.creamOff?.[c.id] || o.cream === c.id).map((c) => { const known = store.menu?.creams?.[c.tone]; const [a, b] = c.tone === 'base' ? [0, 0] : known != null ? [known, known] : CREAM_ADD[c.tone]; return <button key={c.id} className={`sw ${o.cream === c.id ? 'on' : ''}`} onClick={() => set({ cream: c.id })}><i style={{ background: c.hex }} />{c.name}<small>{b === 0 ? '기본' : plus(a, b).trim()}</small></button>; })}</div>
              {!o.noText && form.fontChoice !== false && <><div className="flbl">글씨체</div><div className="chips wrap">{FONTS.map((f) => <button key={f.id} className={`chip ${o.font === f.id ? 'on' : ''}`} style={{ fontFamily: f.css }} onClick={() => set({ font: f.id })}>{f.name}</button>)}</div></>}
              {!o.noText && <><div className="flbl">글씨 색</div><div className="swatches">{TEXT_COLORS.map((c) => <button key={c.id} className={`sw ${o.textColor === c.id ? 'on' : ''}`} onClick={() => set({ textColor: c.id })}><i style={{ background: c.hex }} />{c.name}</button>)}</div></>}
              <div className="flbl">토핑 · 장식</div>
              <div className="chips wrap">{TOPPINGS.map((t) => { const [a, b] = addOf(store, 'toppings', t.id, t.add, o.size); return <button key={t.id} className={`chip ${o.toppings.includes(t.id) ? 'on' : ''}`} onClick={() => toggleIn('toppings', t.id)}>{t.name}{plus(a, b)}</button>; })}</div>
              {form.extras !== false && <><div className="flbl">함께 받기</div><div className="chips wrap">{EXTRAS.filter((t) => t.id !== 'plate').map((t) => { const known = store.menu?.extras?.[t.id]; const [a, b] = known != null ? [known, known] : t.add; return <button key={t.id} className={`chip ${o.extras.includes(t.id) ? 'on' : ''}`} onClick={() => toggleIn('extras', t.id)}>{t.name}{b === 0 ? ' 무료' : plus(a, b)}</button>; })}</div></>}
            </div>
          )}

          <div className="flbl" id="f-me">주문하는 분</div>
          <div className="row"><input className="inp" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={20} /><input className="inp" style={{ flex: 1.4 }} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={inApp ? '010-0000-0000' : '연락처(선택)'} inputMode="tel" maxLength={13} /></div>
          <div className="xs muted" style={{ marginTop: 6 }}>{inApp ? '사장님이 확정·픽업 안내에만 써요. 이 기기와 해당 가게 주문함에만 저장돼요.' : '주문서에 함께 적어 드려요. 서버로 보내지 않아요.'}</div>

          {needNotice && (
            <div className="card pad" style={{ marginTop: 14 }} id="f-notice">
              <div className="b small">{store.name} 안내사항</div>
              {store.notices.map((n, i) => <div key={i} className="small" style={{ padding: '4px 0' }}>{i + 1}. {n}</div>)}
              <label className="check"><input type="checkbox" checked={okNotice} onChange={(e) => setOkNotice(e.target.checked)} />안내사항을 모두 확인했어요</label>
            </div>
          )}
          <div className="card pad" style={{ marginTop: 12 }} id="f-gift">
            <div className="row"><span className="grow"><b className="small">선물로 보내기</b><div className="xs muted">받는 분이 직접 픽업하고, 선물 카드 링크를 보낼 수 있어요</div></span><Toggle on={gift} onChange={setGift} label="선물" /></div>
            {gift && (
              <div style={{ marginTop: 10 }}>
                <input className="inp" value={to} onChange={(e) => setTo(e.target.value)} placeholder="받는 분 이름" maxLength={20} />
                <textarea className="inp" style={{ marginTop: 6, minHeight: 60 }} value={gmsg} onChange={(e) => setGmsg(e.target.value)} placeholder="선물 카드 메시지 (예: 생일 축하해! 맛있게 먹어)" maxLength={80} />
              </div>
            )}
          </div>
          <div className="xs muted center" style={{ margin: '14px 0' }}>{inApp ? '앱 금액은 예상가예요. 최종 금액은 사장님이 주문을 받을 때 정해요' : '아직 입점 전 가게라 예상 견적이에요. 최종 금액은 가게에 확인해요'}</div>
        </div>
      )}

      {/* 하단 고정 바: 예상가 + 버튼 하나 (빈 칸이 있으면 'n개 더 채워 주세요' → 누르면 그 칸으로) */}
      <div className="stickybar ordbar">
        {step === 1
          ? <button className="btn pri grow" disabled={!sel} onClick={() => setStep(2)}>{sel ? `약 ${wonKo(est.lo)} · 다음` : '케이크를 골라 주세요'}</button>
          : need.length ? <button className="btn pri grow" style={{ opacity: 0.88 }} onClick={goNeed}>{need.length}개 더 채워 주세요</button>
          : <button className="btn pri grow" onClick={send}>약 {wonKo(est.lo)} · {inApp ? '다음' : '주문서 완성'}</button>}
      </div>

      <AIStudio open={!!studio} onClose={() => setStudio(null)} inputs={studio?.inputs} opts={o} onUse={putRef} useLabel="이 사진으로 주문하기" sketchTexts={sketchTexts} />
      {sketchSrc && <Portal><Sketch src={sketchSrc} title="그림판 · 원하는 걸 그려 보세요" texts={sketchTexts} onClose={() => setSketchSrc(null)} onSave={(out) => { saveEdited(out, { opts: o }); putRef(out); }} /></Portal>}
    </div>
  );
}
