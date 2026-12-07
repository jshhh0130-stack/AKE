// 사진으로 주문 추가 (11/29 준희 추가) — 사장님 '주문·대화' 화면의 [+ 주문 추가]
// 카톡·인스타 DM 주문 대화를 캡처한 사진을 여러 장 한꺼번에 올리면 → 주문 1건 + 주문서 요약
// 폰 '공유하기'로 에이크에 보낸 사진도 여기로 들어온다 (안드로이드에 앱 설치 시, public/sw.js · manifest share_target)
import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { Sheet, PriceInput, toast } from '../../components/ui.jsx';
import { AiOrb } from '../../components/AiOrb.jsx';
import { useApp, setState } from '../../lib/state.js';
import { nav } from '../../lib/router.js';
import { createKakaoOrder } from '../../lib/orders.js';
import { kakaoToOrder } from '../../lib/kakaoOrder.js';
import { shrink, ocrImages, parseShots, aiReadShots, shotSummary, findCard, cardToResult, cardPhoto } from '../../lib/shotOrder.js';
import { VIA, VIA_IDS } from '../../components/SrcBadge.jsx';
import { SIZES, FLAVORS, RICE_FLAVORS } from '../../data/catalog.js';
import { won } from '../../lib/util.js';

// 예시: 준희가 실제로 주문한 카톡 채널 대화 캡처 4장 (전화번호·계좌는 가림)
const EXAMPLE = [1, 2, 3, 4].map((i) => `./examples/order-shots/junhee-${i}.jpg`);

export default function ShotImport({ open, onClose, onPaste, shared }) {
  const st = useApp();
  const shop = st.shop;
  const [shots, setShots] = useState([]); // { big, small }
  const [step, setStep] = useState(null); // 진행 글
  const [res, setRes] = useState(null); // { f, x, miss }
  const [design, setDesign] = useState(-1);
  const [price, setPrice] = useState(null);
  const [paid, setPaid] = useState(false);
  const [memo, setMemo] = useState('');
  const [via, setVia] = useState('kakao'); // 받은 곳 (주문 목록에 작은 로고로)
  const [viaLink, setViaLink] = useState('');
  const fileRef = useRef(null);
  useEffect(() => { if (open && shared?.length) addFiles(shared); }, [open, shared]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shop) return null;
  const sizes = SIZES.filter((z) => shop.menu?.sizes?.[z.id] != null).length ? SIZES.filter((z) => shop.menu?.sizes?.[z.id] != null) : SIZES;
  const flavors = shop.styles?.includes('rice') ? [...FLAVORS, ...RICE_FLAVORS] : FLAVORS;
  const reset = () => { setShots([]); setStep(null); setRes(null); setDesign(-1); setPrice(null); setPaid(false); setMemo(''); setVia('kakao'); setViaLink(''); };
  const close = () => { reset(); onClose(); };
  async function addFiles(list) {
    const arr = [...list].filter((f) => typeof f === 'string' || f.type?.startsWith('image/')).slice(0, 10 - shots.length);
    if (!arr.length) return;
    setStep('사진 준비 중…');
    try {
      const got = [];
      for (const f of arr) got.push({ big: await shrink(f, 1080, 0.85), small: await shrink(f, 240, 0.62) });
      setShots((s) => [...s, ...got]);
    } catch (e) { toast(e.message || '사진을 읽지 못했어요'); }
    setStep(null);
  }
  const make = async () => {
    if (!shots.length) { toast('주문 대화 캡처를 올려 주세요'); return; }
    let r = null;
    try {
      // 1) 에이크 주문 카드가 있으면 QR에서 그대로 (가장 정확·빠름)
      setStep('주문 카드 QR 찾는 중…');
      const card = await findCard(shots.map((s) => s.big));
      if (card) r = cardToResult(card, shop.id);
      if (!r && st.settings.claudeKey) {
        setStep('AI가 대화를 읽는 중…');
        try { r = await aiReadShots(st.settings.claudeKey, shots.map((s) => s.big)); } catch (e) { toast(`AI 대신 기기 안 글자 인식으로 읽을게요 (${e.message})`, 3000); }
      }
      if (!r) r = parseShots(await ocrImages(shots.map((s) => s.big), setStep));
    } catch (e) { setStep(null); toast(e.message || '글자를 읽지 못했어요', 3000); return; }
    setRes(r);
    setPrice(r.x.price || null);
    setPaid(!!r.x.paid);
    setMemo([r.f.request, ...(r.x.notes || [])].filter(Boolean).join(' · '));
    setVia(/인스타/.test(r.x.channel || '') ? 'insta' : 'kakao');
    // 디자인 사진: AI가 고른 것, 없으면 대화 속 케이크 사진이 있을 법한 첫 장
    setDesign(Number.isInteger(r.x.design) && r.x.design >= 0 && r.x.design < shots.length ? r.x.design : 0);
    setStep(null);
    toast(r.miss.length ? `주문서를 만들었어요 · ${r.miss.length}칸은 확인이 필요해요` : '주문서를 만들었어요', 2600);
  };
  const f = res?.f || {};
  const set = (k, v) => setRes((r) => ({ ...r, f: { ...r.f, [k]: v }, miss: v ? r.miss.filter((i) => i !== k) : r.miss }));
  const Need = ({ k }) => (res?.miss.includes(k) && !f[k] ? <span className="tag warn">확인 필요</span> : null);
  const save = async () => {
    const card = res.x.card;
    const ref = design >= 0 ? (card && design === card.index ? (await cardPhoto(shots[design].big)) || (await shrink(shots[design].big, 480, 0.78)) : await shrink(shots[design].big, 480, 0.78)) : null;
    const o = kakaoToOrder({ ...f, request: [memo, paid ? '입금 완료' : ''].filter(Boolean).join(' · ') }, { shape: res.x.shape || null, extras: [...(f.plateText ? ['plate'] : []), ...(f.candles ? ['candle'] : [])] });
    if (!f.text) { o.noText = true; o.text = ''; }
    if (card) Object.assign(o, { ...card.o, ...Object.fromEntries(Object.entries(o).filter(([k, v]) => ['size', 'flavor', 'date', 'time', 'text', 'noText', 'plateText', 'request', 'allergy'].includes(k) && v !== '' && v != null)) });
    const order = createKakaoOrder(shop, o, { name: f.name || '', phone: f.phone || '' }, price);
    const sum = shotSummary(f, { ...res.x, price, paid }, shots.length);
    setState((s) => ({ ...s, orders: s.orders.map((x) => (x.id === order.id ? { ...x, src: 'photo', imgs: { ...(x.imgs || {}), ...(ref ? { ref } : {}) }, shots: shots.slice(0, 6).map((s2) => s2.small), shotSum: sum, shotChecks: res.x.checks || [], paid, via, viaLink: viaLink.trim() || null, byCard: !!card } : x)) }));
    toast('주문으로 저장했어요 · 달력 · 오늘 픽업 · 장부에도 들어갔어요', 2600);
    close();
    nav(`/o/order/${order.id}`);
  };
  const sum = res ? shotSummary(f, { ...res.x, price, paid }, shots.length) : [];
  return (
    <Sheet open={open} onClose={close} title="사진으로 주문 추가"
      footer={res ? <div className="btns"><button className="btn line" onClick={() => setRes(null)}>사진 다시 고르기</button><button className="btn ok" style={{ flex: 2 }} onClick={save}>주문으로 저장{price ? ` · ${won(price)}` : ''}</button></div>
        : <button className="btn ok block" disabled={!!step || !shots.length} onClick={make}>{step ? <><AiOrb state="searching" size={20} dark color="#ffffff" />{step.replace(/…$/, '')}</> : <><Icon n="wand" size="sm" />주문서 만들기{shots.length ? ` · 사진 ${shots.length}장` : ''}</>}</button>}>
      {!res ? (<>
        <div className="small muted">카톡·인스타 DM으로 받은 주문 대화를 캡처해서 <b>여러 장 한꺼번에</b> 올리세요. 대화를 읽어서 주문 1건과 주문서 요약을 만들어 드려요.</div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const fl = e.target.files; e.target.value = ''; if (fl?.length) addFiles(fl); }} />
        <div className="shotgrid">
          {shots.map((s, i) => (
            <div key={i} className="shot"><img loading="lazy" decoding="async" src={s.small} alt="" /><i>{i + 1}</i><button className="x" aria-label="빼기" onClick={() => setShots((a) => a.filter((_, j) => j !== i))}><Icon n="close" size="sm" /></button></div>
          ))}
          {shots.length < 10 && <button className="shot add" onClick={() => fileRef.current?.click()}><Icon n="plus" /><span>{shots.length ? '더 올리기' : '캡처 고르기'}</span></button>}
        </div>
        {!shots.length && <button className="btn line sm block" style={{ marginTop: 10 }} disabled={!!step} onClick={() => addFiles(EXAMPLE)}><Icon n="image" size="sm" />예시로 해 보기 · 실제 주문 캡처 4장</button>}
        <div className="shotnote"><Icon n="info" size="sm" /><span>안드로이드에서 에이크를 앱으로 설치하면, 카톡·갤러리에서 사진을 고르고 <b>공유 → 에이크</b>로 바로 보낼 수 있어요.</span></div>
        <button className="btn ghost sm block" style={{ marginTop: 6 }} onClick={onPaste}>사진 말고 카톡 글을 붙여넣을래요</button>
      </>) : (
        <div className="kfields">
          <div className="shotsum">
            <div className="hd"><b>주문서 요약</b><small>캡처 {shots.length}장에서 읽음</small></div>
            {sum.map(([k, v]) => <div key={k} className="r"><span>{k}</span><b className={v ? '' : 'none'}>{v || '못 읽음'}</b></div>)}
            {res.x.checks?.length > 0 && <div className="chk">{res.x.checks.map((c, i) => <div key={i}><Icon n="alert" size="sm" />{c}</div>)}</div>}
          </div>
          <div className="klbl">받은 곳 <span className="xs muted" style={{ fontWeight: 500 }}>주문 목록에 작은 로고로 보여요</span></div>
          <div className="chips wrap">{VIA_IDS.map((id) => <button key={id} className={`chip sm ${via === id ? 'on' : ''}`} onClick={() => setVia(id)}>{VIA[id].name}</button>)}</div>
          <input className="inp" style={{ marginTop: 6 }} value={viaLink} onChange={(e) => setViaLink(e.target.value)} placeholder="대화 링크 (선택) · 인스타 DM·카톡 채팅 주소를 넣으면 목록에서 바로 열려요" inputMode="url" />
          <div className="klbl">디자인 사진 <span className="xs muted" style={{ fontWeight: 500 }}>주문서에 붙일 사진을 눌러 고르세요</span></div>
          <div className="shotgrid sm">
            {shots.map((s, i) => <button key={i} className={`shot ${design === i ? 'on' : ''}`} onClick={() => setDesign(design === i ? -1 : i)}><img loading="lazy" decoding="async" src={s.small} alt="" /><i>{i + 1}</i>{design === i && <em>디자인</em>}</button>)}
          </div>
          {res.miss.length > 0 && <div className="note warn" style={{ margin: '10px 0 8px' }}>못 읽은 칸 {res.miss.length}개는 비워 뒀어요. ‘확인 필요’ 칸을 채워 주세요.</div>}
          <div className="kf2">
            <label><span>이름 <Need k="name" /></span><input className="inp" value={f.name || ''} onChange={(e) => set('name', e.target.value)} placeholder="손님 이름" /></label>
            <label><span>연락처</span><input className="inp" value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} placeholder="010-0000-0000" inputMode="tel" /></label>
          </div>
          <div className="kf2">
            <label><span>픽업 날짜 <Need k="date" /></span><input type="date" className="inp" value={f.date || ''} onChange={(e) => set('date', e.target.value)} /></label>
            <label><span>시간 <Need k="time" /></span><input type="time" className="inp" value={f.time || ''} onChange={(e) => set('time', e.target.value)} /></label>
          </div>
          <div className="klbl">사이즈 <Need k="size" /></div>
          <div className="chips wrap">{sizes.map((z) => <button key={z.id} className={`chip sm ${f.size === z.id ? 'on' : ''}`} onClick={() => set('size', z.id)}>{z.name}</button>)}</div>
          <div className="klbl">맛 <Need k="flavor" /></div>
          <div className="chips wrap">{flavors.map((x) => <button key={x.id} className={`chip sm ${f.flavor === x.id ? 'on' : ''}`} onClick={() => set('flavor', x.id)}>{x.name}</button>)}</div>
          <div className="kf2">
            <label><span>케이크 위 문구 <Need k="text" /></span><input className="inp" value={f.text || ''} onChange={(e) => set('text', e.target.value)} placeholder="없으면 비워 두기" /></label>
            <label><span>판 문구</span><input className="inp" value={f.plateText || ''} onChange={(e) => set('plateText', e.target.value)} placeholder="없으면 비워 두기" /></label>
          </div>
          <label className="kf1"><span>메모</span><textarea className="inp" style={{ minHeight: 56 }} value={memo} onChange={(e) => setMemo(e.target.value)} /></label>
          <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />입금 확인함</label>
          <div className="row" style={{ marginTop: 10 }}><span className="grow"><b className="small">금액</b><div className="xs muted">{res.x.price ? '대화에서 사장님이 말한 금액' : '대화에서 금액을 못 찾았어요'}</div></span><div className="pricerow" style={{ border: 0, padding: 0 }}><PriceInput value={price} onChange={(v) => setPrice(v ?? 0)} /></div></div>
        </div>
      )}
    </Sheet>
  );
}
