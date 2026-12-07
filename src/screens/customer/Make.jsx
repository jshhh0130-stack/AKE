// AI로 원하는 케이크 만들기 — 한 흐름
//  만들기 홈(흐름 안내 · 진행 중인 견적 · 내가 만든 사진 · 카테고리 10개) → 사진·레터링 문구·추가 요청 → [바로 만들기] → 결과
//  → [그림 꾸미기](그림판) 또는 [이대로 주문하기] → 이 케이크를 만들 수 있는 가게(1km 이내 · 1km 밖, 가까운 순)
//  → 가게 → 주문서(만든 이미지가 가운데에 들어가 있음) → 사장님께
// 만든 이미지는 st.aiDraft 에 담아 두고 가게·주문서로 넘긴다 (이 기기에만 저장).
import { useMemo, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { Header, PhotoPick, Portal, Sheet, CakeView, Empty, toast } from '../../components/ui.jsx';
import Sketch from '../../components/Sketch.jsx';
import TextPos from '../../components/TextPos.jsx';
import { useApp, setState } from '../../lib/state.js';
import { nav, navAfterSheet } from '../../lib/router.js';
import { makeCakeImage, saveEdited, MAKE_DEFAULT, OCCASIONS, aiErrorText, cleanKey } from '../../lib/imagegen.js';
import { TEXT_POS, textPosLine } from '../../lib/shopMenu.js';
import { CREAMS, TEXT_COLORS, creamOf, textColorOf } from '../../data/catalog.js';
import { loadImage, toDataURL, BAD_PHOTO } from '../../lib/image.js';
import { copyText } from '../../lib/util.js';
import { getStores, rankStores } from '../../lib/stores.js';
import { MAKE_CATS, makeCatOf } from '../../data/makeCats.js';
import { StoreCard, usePlaces, FindSheet } from './Home.jsx';
import { CakeMotion } from '../../components/CakeMotion.jsx';
import { CustomerTabBar } from '../../components/TabBar.jsx';
import { HomeButton } from '../../components/Logo.jsx';
import { SHOP_PHOTO_GROUPS } from '../../lib/shopPhotos.js';
import { won } from '../../lib/util.js';

const BASE = import.meta.env.BASE_URL;
const cardImg = (c) => (c.real ? `${BASE}${c.real}` : c.src ?`${BASE}${c.src}` : c.img ? `${BASE}gallery/s/${c.img}.webp` : c.ex ? `${BASE}examples/${c.ex}.jpeg` : null);
const TEXT_MAX = 28, REQ_MAX = 100;
// 문구 위치 칩 (12/07): 케이크 윗면 · 옆면 · 판 문구 — 토퍼는 빼고, 아래 띠 자리에 '판 문구'(케이크 판 위)
const POS_LIST = [
  { ...TEXT_POS.find((p) => p.id === 'top'), add: 0 },
  { ...TEXT_POS.find((p) => p.id === 'side'), add: 0 },
  { ...TEXT_POS.find((p) => p.id === 'plate'), name: '판 문구', add: 0 },
];
// 팔레트로 고른 색과 가장 가까운 기본 글씨 색 (주문서·가게에는 이 이름으로 넘어간다)
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function nearestInk(hex) {
  const a = rgb(hex);
  return TEXT_COLORS.reduce((best, c) => { const b = rgb(c.hex); const d = a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0); return d < best.d ? { id: c.id, d } : best; }, { id: 'choco', d: Infinity }).id;
}
// 눌러서 펼치는 옵션 줄 (드롭다운): [이름 · 지금 고른 값 ⌄] → 아래로 고르는 칸
function DropRow({ id, open, setOpen, label, value, children }) {
  const on = open === id;
  return (
    <div className={`mk-ddrow ${on ? 'on' : ''}`}>
      <button type="button" className="mk-ddh" aria-expanded={on} onClick={() => setOpen(on ? null : id)}>
        <span className="grow">{label}</span><b>{value}</b><Icon n={on ? 'up' : 'down'} size="sm" />
      </button>
      {on && <div className="mk-ddb fadeup">{children}</div>}
    </div>
  );
}
// 만드는 동안 화면이 꺼지지 않게 (지원하지 않는 폰이면 조용히 넘어간다)
async function keepAwake() { try { return (await navigator.wakeLock?.request('screen')) || null; } catch { return null; } }
const AWAKE_NOTE = '만드는 동안 화면을 끄거나 다른 앱으로 가지 마세요';
const sec = (ms) => (ms != null ? `${(ms / 1000).toFixed(1)}초` : '-');

// 실패했을 때: 왜 안 됐는지 그대로 보여 주고 [오류 내용 복사]
function MakeError({ err, onClose, onRetry }) {
  const i = err?.info || {};
  const tip = i.nokey ? '내 계정 › 지도·AI 연결에서 제미나이 키를 넣어 주세요.'
    : i.timeout || i.retry ? '인터넷이 느리거나 화면이 꺼지면 끊길 수 있어요. 와이파이에서 화면을 켠 채로 다시 해 주세요.'
    : i.status === 400 || i.status === 403 ? '설정에서 키를 지우고 다시 붙여 넣어 주세요. 이 기기·이 브라우저에 저장된 키를 써요.'
    : i.status === 429 ? '오늘 쓸 수 있는 양을 다 썼어요. 잠시 뒤에 다시 해 주세요.'
    : i.step === '사진 읽기' ? '스크린샷이나 다른 사진으로 바꿔서 다시 해 주세요.' : '잠시 뒤에 다시 해 주세요. 계속 안 되면 아래 [오류 내용 복사]를 눌러 보내 주세요.';
  const copy = async () => { toast((await copyText(aiErrorText(err))) ? '오류 내용을 복사했어요' : '복사하지 못했어요. 화면을 캡처해 주세요'); };
  return (
    <Portal>
      <Sheet open onClose={onClose} title="사진을 만들지 못했어요"
        footer={<div className="btns"><button className="btn line" onClick={copy}><Icon n="copy" size="sm" />오류 내용 복사</button>{i.nokey ? <button className="btn pri" onClick={() => { navAfterSheet('/settings', { replace: false }); onClose(); }}>키 연결하러 가기</button> : <button className="btn pri" onClick={onRetry}>다시 만들기</button>}</div>}>
        <p className="mk-errmsg">{err?.message || '알 수 없는 오류예요'}</p>
        <p className="xs muted" style={{ margin: '4px 0 12px' }}>{tip}</p>
        <div className="mk-errtab">
          <div><span>단계</span><b>{i.step || '-'}</b></div>
          <div><span>HTTP 상태</span><b>{i.status ?? (i.step === '보내기' ? '없음 (답을 받기 전에 끊김)' : '-')}</b></div>
          <div><span>구글 오류 문장</span><b>{i.google || '없음'}</b></div>
          <div><span>걸린 시간</span><b>{sec(i.ms)}</b></div>
          {i.tries && <div><span>시도</span><b>{i.tries}</b></div>}
          {i.raw && <div><span>브라우저 오류</span><b>{i.raw}</b></div>}
        </div>
      </Sheet>
    </Portal>
  );
}

function CatImg({ c }) {
  const [bad, setBad] = useState(false);
  const src = cardImg(c);
  if (!src || bad) return <CakeView o={{ shape: 'round', design: c.design || 'simple', cream: 'white', text: c.name }} />;
  return <img decoding="async" src={src} alt="" loading="lazy" onError={() => setBad(true)} />;
}

// ① 만들기 홈: 'AI로 그리기 → 가게 견적 → 골라서 주문'을 크게 보여 주고, 진행 중인 견적 · 내가 만든 사진 · 카테고리 10개
// 하단 바에서 바로 오는 버전(+ · 만들기 탭)에서는 탭 화면, 그 밖에는 뒤로 가기 화면
const SHOP_FACES = SHOP_PHOTO_GROUPS.slice(0, 3).map((g) => g.photos[0]?.thumb).filter(Boolean);
export function MakeHubBody() {
  const st = useApp();
  const reqs = (st.quoteReqs || []).filter((r) => r.status !== 'chosen' && Date.now() - Date.parse(r.at) < 7 * 864e5).slice(0, 3);
  const pics = (st.aiPics || []).slice(0, 8);
  const stores = getStores(st);
  // 지도의 'AI 찾기' · 카메라 단추로 오면(?find=all|photo) 찾기 창을 바로 연다
  const [find, setFind] = useState(() => { const f = new URLSearchParams(location.hash.split('?')[1] || '').get('find'); return f === 'photo' || f === 'all' ? f : null; });
  const toCats = () => document.getElementById('mk-cats')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const quotePic = (p) => { setState({ aiDraft: { id: p.id, cat: p.cat || null, src: p.src, text: p.text || '', request: '', opts: p.opts, memo: p.memo || '', at: Date.now() } }); nav('/c/quote/new'); };
  return (<>
    <section className="hub-hero">
      <small>에이크 AI 케이크</small>
      <h2>원하는 케이크를 그리면<br />가게들이 견적을 보내요</h2>
      <p>사진 한 장이나 문구만 있으면 돼요. 작품이 비슷한 가게 7곳에 한 번에 물어봐요.</p>
      <div className="hub-flow" aria-hidden="true">
        <div><span className="ph"><img src={`${BASE}make-examples/letter.jpg`} alt="" /><em>AI</em></span><b>AI로 그리기</b><small>1분</small></div>
        <Icon n="right" size="sm" />
        <div><span className="ph faces">{SHOP_FACES.map((src) => <img key={src} src={src} alt="" />)}</span><b>가게 7곳 견적</b><small>바로 도착</small></div>
        <Icon n="right" size="sm" />
        <div><span className="ph price"><i>45,000원~</i></span><b>골라서 주문</b><small>비교하고 결정</small></div>
      </div>
      <button className="btn pri block" onClick={toCats}><Icon n="sparkle" size="sm" />지금 만들어 보기</button>
    </section>
    {/* 12/07: 지도에 따로 있던 'AI 찾기'를 여기로 합쳤다 — 말로 · 사진으로 가게 찾기 */}
    <section className="mk-find" id="mk-find">
      <div className="grow"><b><Icon n="search" size="sm" />AI로 가게 찾기</b><small>말이나 사진으로 원하는 케이크를 만드는 가게를 찾아요</small></div>
      <div className="btns">
        <button className="btn sec sm" onClick={() => setFind('all')}><Icon n="chat" size="sm" />말로 찾기</button>
        <button className="btn sec sm" onClick={() => setFind('photo')}><Icon n="camera" size="sm" />사진으로 찾기</button>
      </div>
    </section>
    <FindSheet open={!!find} focus={find} onClose={() => setFind(null)} stores={stores} inMake />
    {reqs.length > 0 && (<>
      <div className="mk-sec"><b>진행 중인 견적</b><span>{reqs.length}개</span></div>
      {reqs.map((r) => {
        const got = r.shops.filter((q) => q.state === 'arrived');
        const low = got.length ? Math.min(...got.map((q) => q.price)) : null;
        return (
          <button key={r.id} className="hub-req" onClick={() => nav(`/c/quote/${r.id}`)}>
            <img src={r.src} alt="" />
            <span className="grow"><b>{r.text ? `“${r.text}”` : `${r.catName} 케이크`}</b><small>{got.length ? `견적 ${got.length}개 · 가장 낮은 ${won(low)}` : '가게에 견적을 물어보는 중'}</small></span>
            <Icon n="right" size="sm" />
          </button>
        );
      })}
    </>)}
    {pics.length > 0 && (<>
      <div className="mk-sec"><b>내가 만든 사진</b><span>눌러서 견적 받기</span></div>
      <div className="hub-pics">{pics.map((p) => <button key={p.id} onClick={() => quotePic(p)} title={p.memo || undefined}><img src={p.src} alt="" loading="lazy" /><span>{p.memo || '견적 받기'}</span></button>)}</div>
    </>)}
    <div className="mk-sec" id="mk-cats"><b>무엇을 케이크로 만들까요?</b><span>{MAKE_CATS.length}가지</span></div>
    <div className="mk-grid">
      {MAKE_CATS.map((c) => (
        <button key={c.id} className="mk-card" onClick={() => nav(`/c/make/${c.id}`)}>
          <div className="im"><CatImg c={c} /></div>
          <small>{c.badge}</small>
          <b>{c.name}</b>
          <span>{c.sub}</span>
          <em>시작하기 ›</em>
        </button>
      ))}
    </div>
    <div className="xs muted" style={{ marginTop: 14, lineHeight: 1.6 }}>카드 사진은 수원 가게들의 실제 케이크 사진이에요. 실제 케이크는 가게마다 조금씩 달라요.</div>
  </>);
}
export function MakeHome() {
  return (
    <div className="screen mk mkhub">
      <div className="apphdr"><HomeButton /><h1>AI 만들기</h1></div>
      <div className="scroll pad with-tab" style={{ paddingTop: 4 }}>
        <MakeHubBody />
      </div>
      <CustomerTabBar current="/c/make" />
    </div>
  );
}
// ② 사진 · 레터링 문구 · 추가 요청 → 바로 만들기
export function MakeForm({ params }) {
  const st = useApp();
  const cat = makeCatOf(params.cat);
  const [img, setImg] = useState(null);
  const [text, setText] = useState('');
  const [req, setReq] = useState('');
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(null); // 실패하면 오류 자세히 창
  const [photoErr, setPhotoErr] = useState('');
  const [op, setOp] = useState(() => ({ ...MAKE_DEFAULT, textColor: params.cat === 'letter' ? 'berry' : 'choco', layout: params.cat === 'letter' ? 'center' : 'below', textPos: 'top' }));
  const setO = (p) => setOp((x) => ({ ...x, ...p }));
  const [dd, setDd] = useState(null); // 펼친 옵션 줄
  const inkHex = op.textHex || textColorOf(op.textColor).hex;
  const inkName = op.textHex ? '직접 고른 색' : textColorOf(op.textColor).name;
  if (!cat) return <div className="screen"><Header title="AI로 케이크 만들기" fallback="/c/make" /><Empty icon="search">카테고리를 찾을 수 없어요.</Empty></div>;
  const hasKey = !!cleanKey(st.settings?.geminiKey);
  const missing = !hasKey ? '구글 제미나이 키를 연결해 주세요' : cat.photo === 'need' && !img ? '이미지를 먼저 올려 주세요' : cat.textNeed && !text.trim() ? '케이크 문구를 적어 주세요' : '';
  // 사진 고르기: 못 여는 사진(HEIC · 아주 큰 사진)이면 바로 알려 준다 · 캔버스는 4096px 안에서 1024px로 줄인다
  const onPick = async (f) => {
    setPhotoErr('');
    try { const el = await loadImage(f); setImg(toDataURL(el, 1024, 0.9)); }
    catch { setPhotoErr(BAD_PHOTO); toast(BAD_PHOTO, 4000); }
  };
  const make = async () => {
    if (missing) { toast(missing); return; }
    setErr(null);
    setBusy('준비하는 중…');
    const lock = await keepAwake();
    try {
      const r = await makeCakeImage({ cat, image: img, text, request: req, opts: op, onStatus: setBusy });
      setState({ aiDraft: { id: r.pic.id, cat: cat.id, src: r.pic.src, text: text.trim(), request: req.trim(), opts: op, engine: r.engine, at: Date.now() } });
      setDone(true); // 완성 모션을 잠깐 보여 주고 결과로
      await new Promise((ok) => setTimeout(ok, 1200));
      nav('/c/make/result');
    } catch (e) { setErr(e); }
    finally { lock?.release?.().catch(() => {}); }
    setBusy('');
  };
  return (
    <div className="screen mk">
      <Header title={cat.name} fallback="/c/make" />
      <div className="scroll pad" style={{ paddingBottom: 120 }}>
        <div className="mk-eyebrow">{cat.badge}</div>
        <h2 className="mk-title">{cat.name}</h2>
        <p className="mk-lead">{cat.sub}</p>

        {cat.photo !== 'none' && (<>
          <div className="mk-lbl">참고 이미지{cat.photo === 'opt' && <span> (선택)</span>}</div>
          {img ? (
            <div className="mk-up has"><img loading="lazy" decoding="async" src={img} alt="" /><div className="mk-upbtns"><PhotoPick onPick={onPick} className="btn xs line">바꾸기</PhotoPick><button className="btn xs line" onClick={() => setImg(null)}>빼기</button></div></div>
          ) : (
            <PhotoPick onPick={onPick} className="mk-up"><span className="ic"><Icon n="upload" /></span><b>탭하여 사진 올리기</b><small>{cat.photo === 'need' ? '사진을 올려 주세요' : '없으면 비워 둬도 돼요'}</small></PhotoPick>
          )}
          {cat.photoHint && <div className="mk-hint">{cat.photoHint}</div>}
          {photoErr && <div className="mk-hint warn">{photoErr}</div>}
        </>)}

        {/* 12/07: 사진 → 레터링 문구 → 요청 사항 → 옵션(눌러서 펼치는 줄). 글씨 느낌·토퍼·글자 크기·모양·사진 느낌·장식은 뺐다.
            판 문구 칸은 따로 두지 않고, 문구 위치의 '아래 띠' 자리에 '판 문구'를 둔다 */}
        <div className="mk-lbl row"><span className="grow">레터링 문구{!cat.textNeed && <span> (선택)</span>}</span><small>{text.length}/{TEXT_MAX}</small></div>
        <input className="inp mk-inp" value={text} maxLength={TEXT_MAX} onChange={(e) => setText(e.target.value)} placeholder={cat.textPh} />

        <div className="mk-lbl row"><span className="grow">요청 사항 <span>(선택 · 글로 자유롭게)</span></span><small>{req.length}/{REQ_MAX}</small></div>
        <textarea className="inp mk-inp" rows={3} value={req} maxLength={REQ_MAX} onChange={(e) => setReq(e.target.value)} placeholder={cat.reqPh} />

        <div className="mk-lbl">옵션 <span>(눌러서 고르기)</span></div>
        <div className="mk-dd">
          {text.trim() && (<>
            <DropRow id="pos" open={dd} setOpen={setDd} label="문구 위치" value={textPosLine(op) || '케이크 윗면'}>
              <TextPos value={op} list={POS_LIST} onChange={setO} showPrice={false} simple />
            </DropRow>
            <DropRow id="ink" open={dd} setOpen={setDd} label="글씨 색" value={<><i className="mk-dot" style={{ background: inkHex }} />{inkName}</>}>
              <div className="mk-sw">
                {TEXT_COLORS.map((c) => <button key={c.id} className={!op.textHex && op.textColor === c.id ? 'on' : ''} onClick={() => setO({ textColor: c.id, textHex: null })}><i style={{ background: c.hex }} />{c.name}</button>)}
                <label className={`mk-pal ${op.textHex ? 'on' : ''}`}><i style={{ background: op.textHex || 'conic-gradient(#e53935, #fdd835, #43a047, #1e88e5, #8e24aa, #e53935)' }} />직접 고르기<input type="color" value={op.textHex || inkHex} onChange={(e) => setO({ textHex: e.target.value, textColor: nearestInk(e.target.value) })} /></label>
              </div>
            </DropRow>
          </>)}
          <DropRow id="occ" open={dd} setOpen={setDd} label="어떤 날이에요?" value={OCCASIONS.find(([id]) => id === op.occasion)?.[1] || '그냥'}>
            <div className="mk-chips">{OCCASIONS.map(([id, nm]) => <button key={id || 'none'} className={op.occasion === id ? 'on' : ''} onClick={() => { setO({ occasion: id }); setDd(null); }}>{nm}</button>)}</div>
          </DropRow>
          {cat.id !== 'remake' && (
            <DropRow id="cream" open={dd} setOpen={setDd} label="크림 색" value={<><i className="mk-dot" style={{ background: creamOf(op.cream).hex }} />{creamOf(op.cream).name}</>}>
              <div className="mk-sw">{CREAMS.map((c) => <button key={c.id} className={op.cream === c.id ? 'on' : ''} onClick={() => { setO({ cream: c.id }); setDd(null); }}><i style={{ background: c.hex }} />{c.name}</button>)}</div>
            </DropRow>
          )}
        </div>

        {!hasKey && (
          <div className="mk-engine">
            <b>구글 제미나이 키를 먼저 연결해 주세요</b><br />이 기기에 키가 아직 없어요. 내 계정 › 지도·AI 연결 › AI 실사 사진에 키를 넣으면 바로 만들 수 있어요.<br /><span className="xs">키는 기기·브라우저마다 따로 저장돼요. 홈 화면에 추가한 앱과 사파리·크롬은 서로 다른 곳이에요.</span>
            <button className="btn sm sec" style={{ marginTop: 10, width: '100%' }} onClick={() => nav('/settings')}>키 연결하러 가기</button>
          </div>
        )}
        <div className="xs muted" style={{ marginTop: 10 }}>올린 사진은 이미지를 만들 때만 쓰고 따로 저장하지 않아요. {AWAKE_NOTE}.</div>
      </div>
      <div className="stickybar mk-bar">
        <span className="grow mk-miss">{missing || '준비됐어요'}</span>
        <button className="btn pri" disabled={!!missing || !!busy} onClick={make}><Icon n="sparkle" size="sm" />바로 만들기</button>
      </div>
      {busy && <CakeMotion status={busy} done={done} note={AWAKE_NOTE} />}
      {err && <MakeError err={err} onClose={() => setErr(null)} onRetry={() => { setErr(null); setTimeout(make, 320); }} />}
    </div>
  );
}

// ③ 결과: 그림 꾸미기 / 이대로 주문하기
// 만든 사진에 붙이는 메모 한 줄 — 결과(aiDraft)와 '내가 만든 사진'(aiPics) 둘 다에 남긴다
const MEMO_MAX = 40;
function saveMemo(id, memo) {
  const m = memo.trim().slice(0, MEMO_MAX);
  setState((s) => ({ ...s, aiDraft: s.aiDraft?.id === id ? { ...s.aiDraft, memo: m } : s.aiDraft, aiPics: (s.aiPics || []).map((p) => (p.id === id ? { ...p, memo: m } : p)) }));
}
export function MakeResult() {
  const st = useApp();
  const d = st.aiDraft;
  const [sketch, setSketch] = useState(false);
  const [memo, setMemo] = useState(d?.memo || '');
  if (!d) return <div className="screen"><Header title="AI로 케이크 만들기" fallback="/c/make" /><Empty icon="sparkle">만든 케이크가 없어요.<div style={{ marginTop: 12 }}><button className="btn pri sm" onClick={() => nav('/c/make', { replace: true })}>케이크 만들러 가기</button></div></Empty></div>;
  const cat = makeCatOf(d.cat);
  const keepMemo = () => { if ((d.memo || '') !== memo.trim()) saveMemo(d.id, memo); };
  const go = (path, opts) => { keepMemo(); nav(path, opts); };
  const pos = d.opts?.textPos ? textPosLine(d.opts) : '';
  return (
    <div className="screen mk">
      <Header title="생성 완료" onBack={() => go(`/c/make/${d.cat}`, { replace: true })} />
      <div className="scroll pad" style={{ paddingBottom: 150 }}>
        <h2 className="mk-title center" style={{ marginTop: 4 }}>나만의 케이크를 완성했어요.</h2>
        <div className="mk-result"><img loading="lazy" decoding="async" src={d.src} alt="만든 케이크" /><span className="ai">AI 예시</span>{d.edited && <span className="ed">그림판으로 꾸밈</span>}</div>
        <label className="mk-memo">
          <span><Icon n="pen" size="sm" />메모 한 줄</span>
          <input className="inp" value={memo} maxLength={MEMO_MAX} onChange={(e) => setMemo(e.target.value)} onBlur={keepMemo} placeholder="예: 엄마 생신용 · 글씨는 조금 더 진하게" />
        </label>
        <div className="mk-sum">
          <div><span>종류</span><b>{cat?.name || '케이크'}</b></div>
          {d.opts && <div><span>크림</span><b>{creamOf(d.opts.cream).name}</b></div>}
          {d.text && <div><span>레터링 문구</span><b>“{d.text}”{d.opts ? ` · ${d.opts.textHex ? '직접 고른 색' : textColorOf(d.opts.textColor).name}` : ''}</b></div>}
          {d.text && pos && <div><span>문구 위치</span><b>{d.opts?.textPos === 'plate' ? '판 문구' : pos}</b></div>}
          {d.opts?.plateText?.trim() && <div><span>판 문구</span><b>“{d.opts.plateText.trim()}”</b></div>}
          {d.request && <div><span>요청</span><b>{d.request}</b></div>}
        </div>
        <button className="linkbtn" style={{ display: 'flex', margin: '10px auto 0' }} onClick={() => go(`/c/make/${d.cat}`, { replace: true })}><Icon n="refresh" size="sm" />다시 만들기</button>
      </div>
      <div className="mk-actions">
        <button className="btn pri block" onClick={() => go('/c/quote/new')}><Icon n="receipt" size="sm" />이 케이크로 견적 받기</button>
        <div className="btns">
          <button className="btn line" onClick={() => { keepMemo(); setSketch(true); }}><Icon n="pen" size="sm" />그림 꾸미기</button>
          <button className="btn line" onClick={() => go('/c/make/shops')}>가게 직접 고르기</button>
        </div>
      </div>
      {sketch && <Portal><Sketch src={d.src} title="그림 꾸미기" onClose={() => setSketch(false)} onSave={(out) => { saveEdited(out, { from: d.id }); setState((s) => ({ ...s, aiDraft: { ...s.aiDraft, src: out, edited: true } })); setSketch(false); toast('꾸민 그림으로 바꿨어요'); }} /></Portal>}
    </div>
  );
}

// ④ 이 케이크를 만들 수 있는 가게 — 1km 이내 · 1km 밖 (가까운 순)
export function MakeShops() {
  const st = useApp();
  usePlaces();
  const d = st.aiDraft;
  const cat = d ? makeCatOf(d.cat) : null;
  const stores = getStores(st);
  const rows = useMemo(() => {
    if (!d) return [];
    const opt = { loc: st.loc, radius: 20, sort: 'near' };
    let r = rankStores(stores, { ...opt, find: { styles: cat?.styles || [] } });
    const exact = r.filter((x) => !x.partial);
    if (exact.length) r = exact;
    if (!r.length) r = rankStores(stores, { ...opt, find: null });
    return r.sort((a, b) => a.d - b.d);
  }, [stores.length, st.loc.lat, st.loc.lng, d?.cat]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) { nav('/c/make', { replace: true }); return null; }
  const near = rows.filter((r) => r.d <= 1);
  const far = rows.filter((r) => r.d > 1).slice(0, 15);
  const fav = (id) => setState((s) => ({ ...s, favs: s.favs.includes(id) ? s.favs.filter((x) => x !== id) : [...s.favs, id] }));
  const card = (r) => <StoreCard key={r.s.id} r={r} fav={st.favs.includes(r.s.id)} onFav={() => fav(r.s.id)} onClick={() => nav(`/store/${r.s.id}?ai=1`)} />;
  return (
    <div className="screen mk">
      <Header title="이 케이크를 만들 수 있는 가게" fallback="/c/make/result" />
      <div className="scroll pad" style={{ paddingTop: 8, paddingBottom: 30 }}>
        <div className="mk-shophead">
          <img loading="lazy" decoding="async" src={d.src} alt="" />
          <div className="grow"><b>{cat?.name || '케이크'} 케이크와 비슷한 가게</b><small>{st.loc.label} 기준 · 가까운 순 · 가게를 눌러 주문하면 이 이미지가 주문서에 들어가요</small></div>
        </div>
        <div className="mk-sec"><b>1km 이내</b><span>{near.length}곳</span></div>
        {near.length ? near.map(card) : <div className="card pad small muted">1km 안에는 맞는 가게가 없어요. 아래 조금 먼 가게를 봐 주세요.</div>}
        <div className="mk-sec"><b>1km 밖</b><span>가까운 순 {far.length}곳</span></div>
        {far.length ? far.map(card) : <div className="card pad small muted">더 먼 곳에도 맞는 가게가 없어요.</div>}
      </div>
    </div>
  );
}
