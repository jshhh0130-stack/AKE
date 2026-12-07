// AI 실사 사진 만들기 — 넣은 사진(또는 고른 옵션)을 실사 케이크 사진으로
// 순서: ① 구글 제미나이(설정에 키가 있으면) → ② 허깅페이스 FLUX(무료 · 토큰이 있으면 하루 사용량이 늘어요)
//       → ③ AI Horde 무료 대기열(느림, 10~20분 · 앱을 닫았다 열어도 이어서 기다림)
// 만든 사진은 '예시 사진'이고 마이 케이크 › 만든 사진에 모인다(이 기기 안에만 저장).
import { getState, setState } from './state.js';
import { notify } from './notify.js';
import { uid } from './util.js';
import { refsFor } from '../data/styleRefs.js';
import { textPosEn } from './shopMenu.js';

// ── 12/06 휴대폰 AI 사진 고치기 (지시문 4-4) ──
// 실패하면 '왜' 실패했는지 그대로 보여 준다: HTTP 상태 · 구글이 보낸 오류 문장 · 단계(사진 읽기/보내기/응답 받기/사진 풀기) · 걸린 시간
export const AI_STEP = { key: '키 확인', read: '사진 읽기', send: '보내기', recv: '응답 받기', decode: '사진 풀기' };
export class AiError extends Error {
  constructor(message, info = {}) { super(message); this.name = 'AiError'; this.info = info; }
}
export const BAD_PHOTO = '이 사진은 열지 못했어요. 스크린샷이나 다른 사진으로 해 주세요';
// 키: 앞뒤 공백·줄바꿈 · 중간 공백까지 지운다 (폰에서 붙여 넣으면 자주 섞여 들어온다)
export const cleanKey = (k) => String(k || '').replace(/\s+/g, '');
// 휴대폰 판별은 화면 폭으로 충분하다
export const isPhone = () => typeof window !== 'undefined' && Math.min(window.innerWidth || 9999, window.screen?.width || 9999) <= 600;
const TIMEOUT_MS = 120000;
const isNetErr = (e) => /load failed|failed to fetch|networkerror|network request failed|fetch failed|network connection was lost/i.test(e?.message || '');
const errLine = (e) => `${e?.name || 'Error'}: ${e?.message || ''}`.slice(0, 200);
// 오류 내용 복사용 글
export function aiErrorText(e) {
  const i = e?.info || {};
  return [
    '[에이크 AI 사진 오류]',
    `내용: ${e?.message || ''}`,
    `단계: ${i.step || '-'}`,
    `HTTP 상태: ${i.status ?? '-'}`,
    `구글 오류 문장: ${i.google || '-'}`,
    `걸린 시간: ${i.ms != null ? `${(i.ms / 1000).toFixed(1)}초` : '-'}`,
    i.model && `모델: ${i.model}`,
    i.tries && `시도: ${i.tries}`,
    i.raw && `브라우저 오류: ${i.raw}`,
    `화면: ${typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '-'} · ${isPhone() ? '휴대폰' : '컴퓨터'}`,
    `브라우저: ${typeof navigator !== 'undefined' ? navigator.userAgent : '-'}`,
    `시각: ${new Date().toLocaleString('ko-KR')}`,
  ].filter(Boolean).join('\n');
}
// 요청 하나: 120초가 넘으면 끊는다 · 보내기/응답 받기 단계를 나눠서 오류를 남긴다
async function postJSON(url, key, body, { model, t0, headers = {} }) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
  const done = () => timer && clearTimeout(timer);
  let r;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), ...(ctl ? { signal: ctl.signal } : {}) });
  } catch (e) {
    done();
    const timeout = e?.name === 'AbortError';
    throw new AiError(timeout ? '120초가 지나도 답이 없어서 멈췄어요' : '요청을 보내지 못했어요 (인터넷 연결이 끊겼거나 막혔어요)', { step: AI_STEP.send, status: null, google: '', raw: errLine(e), model, ms: Date.now() - t0, retry: true, timeout });
  }
  let txt = '';
  try { txt = await r.text(); } catch (e) {
    done();
    const timeout = e?.name === 'AbortError';
    throw new AiError(timeout ? '120초가 지나도 사진을 다 받지 못했어요' : '답을 받다가 끊겼어요', { step: AI_STEP.recv, status: r.status, google: '', raw: errLine(e), model, ms: Date.now() - t0, retry: true, timeout });
  }
  done();
  let j = {};
  try { j = txt ? JSON.parse(txt) : {}; } catch (e) {
    throw new AiError(`구글 서버가 알 수 없는 답을 보냈어요 (${r.status})`, { step: AI_STEP.recv, status: r.status, google: txt.slice(0, 300), raw: errLine(e), model, ms: Date.now() - t0, retry: r.status >= 500 });
  }
  return { r, j };
}

// ── 영어 문장 만들기 (FLUX는 영어를 잘 알아들어요) ──
const CREAM_EN = { white: 'white', pink: 'baby pink', peach: 'peach', butter: 'pastel butter yellow', mint: 'pastel mint green', sky: 'pastel sky blue', lavender: 'pastel lavender', cocoa: 'light cocoa brown', hotpink: 'hot pink', navy: 'navy blue' };
const SHAPE_EN = { round: 'round', heart: 'heart-shaped', square: 'square' };
const DESIGN_EN = { simple: 'simple piped shell border', vintage: 'vintage lambeth piped frills and garlands', heartdots: 'small piped hearts on the sides', flower: 'piped buttercream flowers', drip: 'glossy chocolate drip', character: 'a cute simple drawing hand-piped in buttercream on top', photo: 'an edible printed photo on top' };
const TOP_EN = { cherry: 'red cherries', strawberry: 'fresh strawberries', sprinkle: 'colorful sprinkles', pearl: 'small sugar pearls', ribbon: 'satin ribbon bows', freshflower: 'edible fresh flowers', macaron: 'macarons' };
const KO_EN = [[/핑크|분홍/, 'pink'], [/하늘|스카이|파랑|블루/, 'sky blue'], [/민트|초록/, 'mint green'], [/노랑|노란|버터/, 'butter yellow'], [/보라|라벤더/, 'lavender'], [/흰|하얀|화이트|크림색|아이보리/, 'white ivory'], [/초코|브라운|갈색/, 'chocolate'], [/빨강|빨간|레드/, 'red'], [/체리/, 'cherries'], [/딸기/, 'strawberries'], [/하트/, 'hearts'], [/리본/, 'ribbon bows'], [/장미/, 'roses'], [/꽃|플라워/, 'flowers'], [/진주|펄/, 'sugar pearls'], [/스프링클/, 'sprinkles'], [/별 ?모양|별 장식|별 토핑|스타/, 'stars'], [/구름/, 'clouds'], [/곰/, 'teddy bear'], [/강아지/, 'puppy'], [/고양이/, 'cat'], [/토끼/, 'bunny'], [/빈티지|프릴/, 'vintage frills'], [/미니|작은/, 'small mini size'], [/2단/, 'two tiers'], [/캔들|생일 ?초|파티 ?초|초 ?꽂/, 'birthday candles'], [/마카롱/, 'macarons'], [/사각|네모/, 'square shape'], [/동그란|원형/, 'round shape'], [/금색|골드/, 'gold accents'], [/은색|실버/, 'silver accents']];
export function extraEn(t) {
  if (!t) return '';
  const w = [...new Set(KO_EN.filter(([re]) => re.test(t)).map(([, en]) => en))];
  return w.length ? `, with ${w.join(', ')}` : '';
}
export function optsPrompt(o = {}) {
  const parts = [`${SHAPE_EN[o.shape] || 'round'} ${o.size === 'mini' ? 'small mini ' : ''}korean custom cake`, `smooth ${CREAM_EN[o.cream] || 'white'} buttercream`, DESIGN_EN[o.design] || DESIGN_EN.simple];
  const tops = (o.toppings || []).map((t) => TOP_EN[t]).filter(Boolean);
  if (tops.length) parts.push('decorated with ' + tops.join(', '));
  if ((o.extras || []).includes('candle')) parts.push('thin birthday candles');
  return parts.join(', ');
}
const TAIL = 'soft natural window light, cafe table, shallow depth of field, realistic food photography, high detail';
// mode: 'real'(이 사진처럼 실사로) | 'onCake'(이 그림을 케이크 위에) | 'opts'(고른 옵션대로 새로)
export function buildPrompt(mode, o, extra) {
  const ex = extraEn(extra);
  if (mode === 'real') return `Turn this image into a realistic professional photo of a real Korean custom buttercream cake. Keep the same cake shape, colors and piped decorations${ex}. Remove all text and letters from the cake top and keep it smooth. ${TAIL}.`;
  if (mode === 'onCake') return `Create a realistic photo of a ${optsPrompt(o)} whose top is decorated with this picture, hand-piped in buttercream in a simple cute style${ex}. No text or letters. ${TAIL}.`;
  return `realistic photo of a ${optsPrompt(o)}${ex}, plain smooth top without any text, 45 degree angle, ${TAIL}, no text, no letters`;
}
const NEG = 'cartoon, illustration, drawing, painting, 3d render, text, letters, watermark, blurry, deformed';

// ── 사진 다루기 ──
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async'; i.onload = () => (i.naturalWidth ? res(i) : rej(new Error('사진을 열지 못했어요'))); i.onerror = () => rej(new Error('사진을 열지 못했어요')); i.src = src; });
// <img>로 못 여는 사진(일부 휴대폰 · 아주 큰 결과 사진)은 createImageBitmap 으로 한 번 더
async function loadBitmap(src) {
  if (typeof createImageBitmap !== 'function') throw new Error('사진을 열지 못했어요');
  const b = await (await fetch(src)).blob();
  return createImageBitmap(b);
}
const MAX_CANVAS = 4096; // 휴대폰 캔버스 한도 안에서
// 가운데를 잘라 w×h로 맞추기 (w·h 없으면 긴 쪽 max로 줄이기)
// 휴대폰(특히 아이폰 사파리)은 캔버스 메모리 한도가 있어서, 다 쓴 캔버스는 바로 0×0으로 돌려준다
export async function fitImage(src, { max = 720, w, h, type = 'image/jpeg', q = 0.86 } = {}) {
  let img;
  try { img = await loadImg(src); } catch (e) { img = await loadBitmap(src).catch(() => { throw e; }); }
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  if (!W0 || !H0) throw new Error('사진을 열지 못했어요');
  let sx = 0, sy = 0, sw = W0, sh = H0, ow, oh;
  if (w && h) { const r = w / h; if (W0 / H0 > r) { sw = H0 * r; sx = (W0 - sw) / 2; } else { sh = W0 / r; sy = (H0 - sh) / 2; } ow = Math.min(w, MAX_CANVAS); oh = Math.min(h, MAX_CANVAS); }
  else { const s = Math.min(1, Math.min(max, MAX_CANVAS) / Math.max(W0, H0)); ow = Math.max(1, Math.round(W0 * s)); oh = Math.max(1, Math.round(H0 * s)); }
  const c = document.createElement('canvas'); c.width = ow; c.height = oh;
  let out = '';
  try {
    const x = c.getContext('2d');
    if (!x) throw new Error('사진을 그릴 수 없어요');
    x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, ow, oh);
    x.drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh);
    out = c.toDataURL(type, q);
  } finally {
    c.width = 0; c.height = 0;
    if (typeof img.close === 'function') img.close();
  }
  if (!out || out.length < 200) throw new Error('사진을 만들 메모리가 모자라요'); // 메모리가 모자라면 'data:,' 가 나온다
  return out;
}
async function urlToDataURL(url, max = 720) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('만든 사진을 받아 오지 못했어요');
  const b = await r.blob();
  const u = URL.createObjectURL(b);
  try { return await fitImage(u, { max }); } finally { setTimeout(() => URL.revokeObjectURL(u), 3000); }
}
const rnd = () => Math.floor(Math.random() * 1e9);

// ── ① 구글 제미나이 (사진 고치기를 아주 잘해요 · 유료 키) ──
function findImage(o) { // 응답 어디에 있든 base64 사진 찾기 (보낸 사진이 되돌아오는 칸 · Pro의 '생각 중 초안' 사진은 건너뛰고 마지막 완성본)
  let out = null;
  const walk = (x, k) => {
    if (!x || typeof x !== 'object' || k === 'input' || k === 'contents' || x.thought === true) return;
    const mt = x.mime_type || x.mimeType;
    if (typeof x.data === 'string' && x.data.length > 800 && (!mt || /^image\//.test(mt))) { out = `data:${mt || 'image/png'};base64,${x.data}`; return; }
    for (const [kk, v] of Object.entries(x)) walk(v, kk);
  };
  walk(o);
  return out;
}
const gErr = (j, status) => { const m = j?.error?.message || ''; if (status === 400 && /API key/i.test(m)) return '제미나이 키가 맞지 않아요'; if (status === 403) return '제미나이 키 권한(결제·API 사용 설정)을 확인해 주세요'; if (status === 429) return '제미나이 사용량이 다 됐어요'; if (status >= 500) return `구글 서버가 잠시 답하지 못했어요 (${status})`; return m ? `제미나이: ${m.slice(0, 80)}` : '제미나이가 사진을 만들지 못했어요'; };
const stopNow = (status, j) => [401, 403, 429].includes(status) || (status === 400 && /API key/i.test(j?.error?.message || ''));
// 사진이 없는 답: 구글이 보낸 오류 문장(없으면 멈춘 이유)을 남긴다
const noImageErr = (j, r, model, t0, tries) => {
  const why = j?.error?.message || [j?.promptFeedback?.blockReason && `blockReason: ${j.promptFeedback.blockReason}`, j?.candidates?.[0]?.finishReason && `finishReason: ${j.candidates[0].finishReason}`].filter(Boolean).join(' · ') || (r.ok ? '사진이 들어 있지 않은 답이 왔어요' : '');
  return new AiError(gErr(j, r.status), { step: AI_STEP.recv, status: r.status, google: why.slice(0, 300), model, ms: Date.now() - t0, tries, retry: r.status >= 500 });
};
const GC = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
// models 를 주면(글씨가 중요한 'AI로 케이크 만들기') 그 모델들만 순서대로 — 글씨를 잘 쓰는 gemini-3-pro-image 먼저, 안 되면 gemini-3.1-flash-image 로 한 번 더
// image: 사진 한 장(dataURL) 또는 여러 장 배열 (손님 사진 + 스타일 참고 사진)
async function gemini(key, text, image, aspect = '4:5', models = null, { onStatus, t0 = Date.now() } = {}) {
  key = cleanKey(key);
  const imgs = (Array.isArray(image) ? image : [image]).filter(Boolean);
  if (Array.isArray(image)) image = imgs[0] || null;
  const mime = image ? image.slice(5, image.indexOf(';')) : null;
  const b64 = image ? image.split(',')[1] : null;
  let last = null;
  const tries = [];
  if (models) {
    const imgParts = imgs.map((d) => ({ inline_data: { mime_type: d.slice(5, d.indexOf(';')), data: d.split(',')[1] } }));
    for (const [n, model] of models.entries()) {
      if (n > 0) onStatus?.(last?.info?.timeout ? '시간이 오래 걸려서 다른 방법으로 한 번 더 그려요…' : '한 번 더 그려 보는 중…');
      try {
        const { r, j } = await postJSON(GC(model), key, { contents: [{ role: 'user', parts: [{ text }, ...imgParts] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } } }, { model, t0 });
        const img = findImage(j); if (img) return { img, model };
        tries.push(`${model} ${r.status}`);
        last = noImageErr(j, r, model, t0, tries.join(' → '));
        if (stopNow(r.status, j)) break;
      } catch (e) {
        tries.push(`${model} ${e.info?.timeout ? '시간 초과' : e.info?.status || '연결 오류'}`);
        last = e instanceof AiError ? e : new AiError('요청을 보내지 못했어요', { step: AI_STEP.send, raw: errLine(e), model, ms: Date.now() - t0, retry: isNetErr(e) });
        last.info.tries = tries.join(' → ');
      }
    }
    throw last || new AiError('제미나이가 사진을 만들지 못했어요', { step: AI_STEP.recv, ms: Date.now() - t0 });
  }
  // 새 방식 (Interactions API, 2026)
  try {
    const model = 'gemini-nano-banana-2.1';
    const { r, j } = await postJSON('https://generativelanguage.googleapis.com/v1beta/interactions', key, { model, input: [{ type: 'text', text }, ...(image ? [{ type: 'image', mime_type: mime, data: b64 }] : [])], response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: aspect } }, { model, t0, headers: { 'Api-Revision': '2026-05-20' } });
    const img = findImage(j); if (img) return { img, model };
    tries.push(`${model} ${r.status}`);
    last = noImageErr(j, r, model, t0, tries.join(' → '));
    if (stopNow(r.status, j)) throw last;
  } catch (e) { if (e instanceof AiError && stopNow(e.info.status, {})) throw e; if (e instanceof AiError && /키|권한|사용량/.test(e.message)) throw e; last = e instanceof AiError ? e : last; }
  // 예전 방식 (generateContent)
  for (const model of ['gemini-3.1-flash-image', 'gemini-2.5-flash-image']) {
    try {
      const { r, j } = await postJSON(GC(model), key, { contents: [{ parts: [{ text }, ...(image ? [{ inline_data: { mime_type: mime, data: b64 } }] : [])] }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } } }, { model, t0 });
      const img = findImage(j); if (img) return { img, model };
      tries.push(`${model} ${r.status}`);
      last = noImageErr(j, r, model, t0, tries.join(' → '));
      if (stopNow(r.status, j)) break;
    } catch (e) {
      tries.push(`${model} ${e.info?.timeout ? '시간 초과' : e.info?.status || '연결 오류'}`);
      last = e instanceof AiError ? e : new AiError('요청을 보내지 못했어요', { step: AI_STEP.send, raw: errLine(e), model, ms: Date.now() - t0 });
      last.info.tries = tries.join(' → ');
    }
  }
  throw last || new AiError('제미나이가 사진을 만들지 못했어요', { step: AI_STEP.recv, ms: Date.now() - t0 });
}

// ── ② 허깅페이스 FLUX (공개 모델 · 무료 사용량은 인터넷 주소마다 하루 몇 번) ──
const HF = { kontext: 'https://black-forest-labs-flux-1-kontext-dev.hf.space', schnell: 'https://black-forest-labs-flux-1-schnell.hf.space' };
const cfgCache = {};
const hfConfig = (base) => (cfgCache[base] ||= fetch(`${base}/config`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('무료 AI 서버가 응답하지 않아요')))).catch((e) => { delete cfgCache[base]; throw e; }));
async function hfRun(base, data, token, onStatus) {
  const cfg = await hfConfig(base);
  const fn_index = cfg.dependencies.findIndex((d) => d.api_name === 'infer');
  if (fn_index < 0) throw new Error('무료 AI 서버 형식이 바뀌었어요');
  const trigger_id = cfg.dependencies[fn_index].targets?.[0]?.[0] ?? null;
  const session_hash = Math.random().toString(36).slice(2, 12);
  const auth = token ? { Authorization: `Bearer ${token}` } : {};
  const j = await fetch(`${base}/gradio_api/queue/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ data, fn_index, session_hash, event_data: null, trigger_id }) });
  if (!j.ok) throw new Error(`무료 AI 서버 오류 (${j.status})`);
  const res = await fetch(`${base}/gradio_api/queue/data?session_hash=${session_hash}`, { headers: auth });
  if (!res.ok || !res.body) throw new Error('무료 AI 서버에 연결하지 못했어요');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      let msg; try { msg = JSON.parse(line.slice(5)); } catch { continue; }
      if (msg.msg === 'estimation') onStatus?.({ stage: 'hf', msg: msg.rank ? `무료 AI 줄 서는 중 · 앞에 ${msg.rank}명` : '무료 AI가 준비 중…' });
      else if (msg.msg === 'process_starts') onStatus?.({ stage: 'hf', msg: 'AI가 그리는 중… (20~40초)' });
      else if (msg.msg === 'process_completed') {
        reader.cancel().catch(() => {});
        if (!msg.success) { const e = new Error(msg.output?.error || msg.title || '무료 AI가 사진을 만들지 못했어요'); e.quota = /quota|limit/i.test(e.message); throw e; }
        const f = msg.output?.data?.[0];
        const url = f?.url || (f?.path ? `${base}/gradio_api/file=${f.path}` : null);
        if (!url) throw new Error('결과 사진이 없어요');
        return url;
      }
    }
  }
  reader.cancel().catch(() => {});
  throw new Error('무료 AI가 너무 오래 걸려요');
}

// ── ③ AI Horde 무료 대기열 (이름 없이 · 줄이 길면 10~20분) ──
const HORDE = 'https://aihorde.net/api/v2';
const HH = { 'Content-Type': 'application/json', apikey: '0000000000', 'Client-Agent': 'aike-cake-app:0.3:anon' };
async function hordeSubmit({ prompt, image, mode, w = 768, h = 960 }) {
  const body = image
    ? { prompt: `${prompt.replace(/Turn this image into |Create /, '')} ### ${NEG}`, params: { width: w, height: h, steps: 24, cfg_scale: 6, sampler_name: 'k_euler_a', denoising_strength: mode === 'onCake' ? 0.78 : 0.62, n: 1 }, models: ['AlbedoBase XL (SDXL)'], source_image: (await fitImage(image, { w, h, type: 'image/webp', q: 0.9 })).split(',')[1], source_processing: 'img2img', r2: false, nsfw: false, censor_nsfw: true, shared: false }
    : { prompt, params: { width: w, height: h, steps: 4, cfg_scale: 1, sampler_name: 'k_euler', n: 1 }, models: ['Flux.1-Schnell fp8 (Compact)'], r2: false, nsfw: false, censor_nsfw: true, shared: false };
  const r = await fetch(`${HORDE}/generate/async`, { method: 'POST', headers: HH, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.id) throw new Error(j.message ? `무료 대기열: ${j.message.slice(0, 80)}` : '무료 대기열에 넣지 못했어요');
  return j.id;
}

// 만든 사진 저장 (최근 8장)
function savePic(pic) {
  setState((s) => ({ ...s, aiPics: [pic, ...(s.aiPics || []).filter((p) => p.id !== pic.id)].slice(0, 8) }));
  return pic;
}
export const removePic = (id) => setState((s) => ({ ...s, aiPics: (s.aiPics || []).filter((p) => p.id !== id) }));
export function saveEdited(src, base = {}) { // 그림판으로 고친 사진도 '내가 만든 사진'에
  return savePic({ id: 'my-' + uid(), src, at: Date.now(), mode: base.mode || 'edit', opts: base.opts || {}, engine: base.engine || 'sketch', edited: true, from: base.id || base.from || null });
}
const optsOf = (o = {}) => ({ design: o.design, shape: o.shape, cream: o.cream, size: o.size, toppings: o.toppings, styles: o.styles });

// 대기열 일감 기다리기 (앱을 다시 열면 이어서)
let polling = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function resumeAIJobs() {
  if (polling) return;
  polling = true;
  try {
    while ((getState().aiJobs || []).length) {
      for (const job of getState().aiJobs || []) {
        try {
          if (Date.now() - job.at > 70 * 60e3) { dropJob(job.id); notify('c', 'status', 'AI 사진을 만들지 못했어요', '무료 대기열이 너무 길었어요. 다시 해 주세요', '/c/orders?made=1'); continue; }
          const c = await (await fetch(`${HORDE}/generate/check/${job.hid}`, { headers: HH })).json();
          if (c.faulted || c.is_possible === false) { dropJob(job.id); notify('c', 'status', 'AI 사진을 만들지 못했어요', '무료 대기열에서 실패했어요. 다시 해 주세요', '/c/orders?made=1'); continue; }
          if (!c.done) { setState((s) => ({ ...s, aiJobs: (s.aiJobs || []).map((j) => (j.id === job.id ? { ...j, queue: c.queue_position, wait: c.wait_time } : j)) })); continue; }
          const st = await (await fetch(`${HORDE}/generate/status/${job.hid}`, { headers: HH })).json();
          const g = st.generations?.[0];
          if (!g?.img || g.censored) { dropJob(job.id); continue; }
          const src = await fitImage(/^https?:/.test(g.img) ? g.img : `data:image/webp;base64,${g.img}`, { max: 720 });
          const pic = savePic({ id: 'my-' + uid(), src, at: Date.now(), mode: job.mode, opts: job.opts, engine: 'horde', job: job.id });
          dropJob(job.id);
          notify('c', 'status', 'AI 실사 사진이 완성됐어요', '마이 케이크 › 만든 사진에서 볼 수 있어요', `/c/cake/${pic.id}`);
        } catch (e) { console.warn('ai job', e); }
      }
      await sleep(9000);
    }
  } finally { polling = false; }
}
const dropJob = (id) => setState((s) => ({ ...s, aiJobs: (s.aiJobs || []).filter((j) => j.id !== id) }));

/**
 * 실사 사진 만들기.
 * @returns {Promise<{pic?:object, job?:object, engine:string, note?:string}>} 바로 만들면 pic, 대기열로 가면 job
 */
export async function makeRealistic({ mode = 'real', image = null, opts = {}, extra = '', onStatus }) {
  const { hfToken } = getState().settings || {};
  const geminiKey = cleanKey(getState().settings?.geminiKey);
  const prompt = buildPrompt(image ? mode : 'opts', opts, extra);
  const meta = { mode: image ? mode : 'opts', opts: optsOf(opts) };
  const notes = [];
  let input = null;
  if (image) {
    try { input = await fitImage(image, isPhone() ? { max: 768, q: 0.85 } : { max: 1024, q: 0.9 }); }
    catch (e) { throw new AiError(BAD_PHOTO, { step: AI_STEP.read, raw: errLine(e), ms: 0 }); }
  }
  if (geminiKey) {
    onStatus?.({ stage: 'gemini', msg: '제미나이가 그리는 중… (10~30초)' });
    try {
      const ko = { real: '이 사진을 실제 한국 커스텀 버터크림 케이크 사진처럼 실사로 바꿔 주세요. 모양·색·짜기 장식은 그대로, 케이크 윗면의 글자는 지우고 매끈하게.', onCake: '이 그림을 크림으로 짠 그림처럼 올린 한국 커스텀 케이크 실사 사진을 만들어 주세요. 글자는 넣지 마세요.', opts: '아래 옵션의 한국 커스텀 케이크 실사 사진을 만들어 주세요. 윗면은 글자 없이 매끈하게.' }[meta.mode];
      const g = await gemini(geminiKey, `${ko}${extra ? ` 추가 요청: ${extra}.` : ''}\n${prompt}`, input, '4:5', null, { onStatus: (m) => onStatus?.({ stage: 'gemini', msg: m }) });
      const src = await fitImage(g.img, { max: 720 });
      return { pic: savePic({ id: 'my-' + uid(), src, at: Date.now(), ...meta, engine: 'gemini' }), engine: 'gemini' };
    } catch (e) { notes.push(e.message); onStatus?.({ stage: 'hf', msg: `${e.message} · 무료 AI로 바꿔서 해 볼게요` }); }
  }
  try {
    onStatus?.({ stage: 'hf', msg: '무료 AI(FLUX)에 연결하는 중…' });
    const url = input
      ? await hfRun(HF.kontext, [{ url: input, meta: { _type: 'gradio.FileData' } }, prompt, rnd(), false, 2.5, 24], hfToken, onStatus)
      : await hfRun(HF.schnell, [prompt, rnd(), false, 768, 960, 4], hfToken, onStatus);
    onStatus?.({ stage: 'hf', msg: '사진을 받아 오는 중…' });
    const src = await urlToDataURL(url);
    return { pic: savePic({ id: 'my-' + uid(), src, at: Date.now(), ...meta, engine: 'flux' }), engine: 'flux' };
  } catch (e) { notes.push(e.quota ? '오늘 무료 빠른 AI 사용량이 다 됐어요' : e.message); }
  onStatus?.({ stage: 'horde', msg: '무료 대기열에 넣는 중…' });
  const hid = await hordeSubmit({ prompt, image: input, mode: meta.mode });
  const job = { id: uid('job'), hid, at: Date.now(), ...meta, queue: null, wait: null };
  setState((s) => ({ ...s, aiJobs: [...(s.aiJobs || []), job] }));
  resumeAIJobs();
  return { job, engine: 'horde', note: notes[notes.length - 1] };
}

// ── AI로 케이크 만들기 (카테고리 10개 · 케이크잇처럼 '사진 + 문구 + 요청 + 꾸미기 옵션' → 한 번에 한 장) ──
// 글씨까지 들어간 사진을 한 번에 만든다 (구글 제미나이 키로만 · 글씨를 제일 잘 쓰는 나노바나나 Pro 먼저).
// 글씨를 놓치지 않게: 첫 문장에 글귀를 넣고, 글귀를 '케이크 디자인의 일부'로 설명하고, 짧고 분명하게, 마지막에 한 번 더.
// 12/06: 품질 고르기는 지웠다 — 늘 글씨를 잘 쓰는 모델(gemini-3-pro-image) 먼저. 예전에 저장된 quality 값은 읽어도 쓰지 않는다.
// 문구 위치는 주문서와 같은 칩(textPos · [+ 자세히] textSpot/textSize/textShape). layout 은 예전 만든 사진을 다시 그릴 때만 쓴다.
export const MAKE_DEFAULT = { shape: 'round', size: 'h1', cream: 'white', textColor: 'choco', font: 'jua', layout: 'below', toppings: [], candle: false, photo: 'top', occasion: '', plateText: '', plateLayout: 'arc', plateHearts: true };
export const LAYOUTS = [['below', '그림 아래'], ['above', '그림 위'], ['bubble', '말풍선 안'], ['arcbottom', '아래 테두리 따라'], ['arc', '테두리 따라 둥글게'], ['center', '가운데 크게']];
// 어떤 날이에요? (케이크잇 도안 분류처럼) — 날에 맞는 작은 장식을 더한다
export const OCCASIONS = [['', '그냥'], ['birthday', '생일'], ['couple', '커플·기념일'], ['thanks', '감사·스승의날'], ['parents', '어버이날'], ['congrats', '축하·합격'], ['xmas', '크리스마스']];
const OCC_EN = {
  birthday: 'a birthday cake — a few tiny piped colorful stars as accents',
  couple: 'an anniversary cake for a couple — a few small piped red hearts as accents',
  thanks: 'a thank-you cake for a teacher — two or three small piped red carnations as accents',
  parents: 'a Parents\' Day cake — two or three small piped red carnations as accents',
  congrats: 'a congratulations cake — a few tiny piped stars and confetti dots as accents',
  xmas: 'a Christmas cake — small piped holly leaves with red berries and tiny white stars as accents',
};
// 사진 느낌: 위에서 찍은 도안 사진(케이크잇·인스타 레터링 케이크처럼) / 카페 테이블 45°
const PHOTO_EN = {
  top: 'Photo: shot straight from above (top-down flat lay, 90 degrees) like a Korean lettering-cake product photo — the cake sits on a plain white square cake board on a light grey table, bright soft diffused daylight, clean minimal background, the round top fills about 75% of the square frame so the drawing and all the writing are large, flat and perfectly readable; sharp focus, real buttercream texture with soft natural shadows, true colors.',
  cafe: 'Photo: the cake on a cream ceramic plate and a beige linen napkin on a warm oak café table, soft natural window light, shot from a 45-degree high angle so the whole top and all the writing are clearly visible, sharp focus, real buttercream texture, true colors, shallow depth of field.',
};
const SIZE_EN = { mini: 'small 12cm mini', h1: '15cm (6-inch)', h2: '18cm (7-inch)', h3: '21cm (8-inch)' };
const SHAPE_EN2 = { round: 'round', heart: 'heart-shaped', square: 'square' };
const CREAM_EN2 = { white: 'soft ivory white', pink: 'pastel baby pink', peach: 'pastel peach', butter: 'pastel butter yellow', mint: 'pastel mint green', sky: 'pastel sky blue', lavender: 'pastel lavender', cocoa: 'light cocoa brown', hotpink: 'vivid hot pink', navy: 'deep navy blue' };
const INK_EN = { berry: 'deep raspberry pink', choco: 'dark chocolate brown', navy: 'navy blue', black: 'black', white: 'pure white', gold: 'metallic gold' };
const FONT_EN = { jua: 'cute, chubby, rounded Korean handwriting', pen: 'thin casual Korean handwriting', gaegu: 'playful wobbly Korean handwriting', gowun: 'neat, clean Korean letters', melody: 'cute bouncy Korean handwriting' };
const PLACE_EN = {
  below: 'centered below the drawing',
  above: 'centered above the drawing',
  bubble: 'inside a hand-piped speech bubble next to the drawing (like Korean doodle cakes)',
  arcbottom: 'curving along the lower inner edge of the top, following the round border like a smile, under the drawing',
  arc: 'curving in an arc along the inner edge of the top, around the drawing',
  center: 'large in the center of the top',
};
const TOP_EN2 = {
  cherry: 'three glossy red cherries with stems on one side of the top edge',
  strawberry: 'a few fresh halved strawberries on one side of the top',
  sprinkle: 'a light scatter of tiny colorful sprinkles near the edge',
  pearl: 'small edible white sugar pearls around the border',
  ribbon: 'a satin ribbon bow on the side of the cake',
  freshflower: 'a small cluster of edible fresh flowers on one side of the top',
  macaron: 'two pastel macarons on the top edge',
};
// 한글 문구를 한 줄(짧으면) 또는 두 줄로 — 받는 사람 이름이 보통 앞에 와서 첫 줄이 너무 길지 않게
// 예) "콩이야 / 생일 축하해", "엄마 아빠 / 사랑해요"
function splitLines(t) {
  if (t.length <= 9 || !t.includes(' ')) return [t];
  const mid = t.length / 2;
  let best = -1;
  [...t].forEach((c, i) => { if (c === ' ' && i <= t.length - i - 1 + 2 && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i; });
  if (best < 0) best = t.indexOf(' ');
  return [t.slice(0, best), t.slice(best + 1)];
}
const spellOut = (s) => [...s].filter((c) => c !== ' ').join(' ');

export function cakePrompt(cat, { text = '', request = '', hasImage = false, opts = {}, refCount = 0 } = {}) {
  const o = { ...MAKE_DEFAULT, ...opts };
  const t = text.trim(), rq = request.trim();
  // 12/07: 글씨 색은 팔레트에서 직접 고를 수 있다 (textHex) — 고른 색을 그대로 알려 준다
  const ink = /^#[0-9a-f]{6}$/i.test(o.textHex || '') ? `the exact color ${o.textHex} (close to ${INK_EN[o.textColor] || 'the chosen color'})` : INK_EN[o.textColor] || INK_EN.choco;
  const layout = cat.id === 'letter' && o.layout === 'below' ? 'center' : o.layout;
  // 12/06: 주문서와 같은 문구 위치 칩 — 자리를 안 골랐으면 문구 케이크는 가운데, 그림 케이크는 그림 아래
  const posOn = !!o.textPos;
  const tpos = o.textPos || 'top';
  const spot = o.textSpot || (tpos === 'top' ? (cat.id === 'letter' ? 'center' : 'bottom') : undefined);
  const oneLine = posOn ? (o.textShape === 'arc' || tpos !== 'top') : ['arc', 'arcbottom'].includes(layout);
  const lines = t && !oneLine ? splitLines(t) : t ? [t] : []; // 테두리 따라 · 옆면 · 띠 · 토퍼 글씨는 한 줄
  const out = [];
  // 첫 문장: 글귀가 들어간 레터링 케이크 사진
  const pt0 = (o.plateText || '').trim();
  out.push(t
    ? `A photorealistic photo of a Korean custom lettering cake (레터링 케이크) with the Korean words "${t}" hand-piped ${posOn && tpos !== 'top' ? 'on the cake' : 'on top'} in ${ink} buttercream${pt0 ? `, and the words "${pt0}" piped on the white cake board under it` : ''}.`
    : pt0 ? `A photorealistic photo of a Korean custom cake on a white square cake board, with the Korean words "${pt0}" hand-piped on the board (no writing on the cake top).`
    : 'A photorealistic photo of a Korean custom cake from a small boutique bakery, with no writing on it.');
  // 같이 보낸 사진들의 역할
  if (refCount) {
    out.push(`Attached images: ${hasImage ? `image 1 is the customer's reference photo for the design; images 2-${refCount + 1}` : `images 1-${refCount}`} are STYLE REFERENCES — real photos of Korean lettering cakes from small bakeries. Match their real-life look: thin, glossy hand-piped buttercream lines, cute rounded hand-written Korean letters piped directly on the cream, simple flat-colored piped drawings with dark outlines, clean minimal layout and soft natural light. Do NOT copy their words, characters, drawings, colors, boxes or layout — only the piping style and realism.`);
  }
  // 케이크
  const cake = cat.cake === '' ? 'The cake has the same shape and size as the cake in the attached photo.'
    : cat.id === 'shape' ? `The cake is a sculpted specially-shaped cake covered in smooth ${CREAM_EN2[o.cream] || CREAM_EN2.white} buttercream with a small piped pearl border.`
    : `The cake is a ${SHAPE_EN2[o.shape] || 'round'} ${SIZE_EN[o.size] || SIZE_EN.h1} two-layer cake covered in smooth matte ${CREAM_EN2[o.cream] || CREAM_EN2.white} buttercream, with a neat border of small piped buttercream pearls.`;
  out.push(cake);
  // 윗면: 그림 + 글귀
  const design = cat.id === 'letter' ? 'a plain smooth top where the lettering is the main design, with a few tiny piped hearts as accents'
    : (hasImage ? cat.en : cat.enNoImg || cat.en).replace(/,? ?(large and )?centered on the upper two-thirds of the top\.?$/, '').replace(/\.$/, '');
  out.push(`On the top: ${design}${hasImage && !['photo', 'remake'].includes(cat.id) ? ' (use the attached photo only as the reference — make a brand-new photo of a real cake, do not paste the photo)' : ''}.`);
  if (t) {
    const place = posOn ? textPosEn({ ...o, textPos: tpos, textSpot: spot }) : PLACE_EN[layout] || PLACE_EN.below;
    out.push(`The lettering "${t}" is written ${place}${lines.length > 1 ? `, on two lines: "${lines[0]}" / "${lines[1]}"` : ', on one line'}, in ${FONT_EN[o.font] || FONT_EN.jua}, piped in ${ink} buttercream, clear enough to read easily. The Hangul characters are exactly: ${spellOut(t)}.`);
  }
  // 장식
  const deco = [...(o.toppings || []).map((x) => TOP_EN2[x]).filter(Boolean), o.candle && 'two thin pastel birthday candles at the back of the top (unlit)'].filter(Boolean);
  if (OCC_EN[o.occasion]) out.push(`Occasion: ${OCC_EN[o.occasion]}.`);
  out.push(deco.length ? `Decorations (only these): ${deco.join('; ')} — kept away from the lettering and the drawing.` : 'No other toppings.');
  // 판 문구: 케이크 아래 흰 사각 판에 짜는 작은 글씨 (예: "우리 예진공주의 축생일 from. 친구들")
  const pt = (o.plateText || '').trim();
  if (pt) {
    out.push(`Cake board writing (판 문구): the cake sits on a plain white square cake board with a wide empty margin, and on the BOARD itself (not on the cake) the Korean words "${pt}" are hand-piped in thin glossy ${ink} buttercream in small cute handwriting — ${o.plateLayout === 'line' ? 'in one straight line on the board below the cake' : 'curving along the board around the bottom of the round cake, following its shape'}${o.plateHearts !== false ? ', with a tiny piped red heart at each end' : ''}. The Hangul characters on the board are exactly: ${spellOut(pt)}.`);
  }
  // 손님 요청
  if (rq) out.push(`Customer request (Korean, follow it): "${rq}"${extraEn(rq) ? ` (${extraEn(rq).replace(/^, with /, '')})` : ''}.`);
  // 사진 (판 문구가 있으면 판이 보이게 항상 흰 사각 판 위에서)
  out.push(`${pt ? PHOTO_EN.top : PHOTO_EN[o.photo] || PHOTO_EN.top} No people, no hands, no utensils, no packaging, no watermark or logo, no cartoon or 3D-render look.`);
  if (t || pt) out.push(`Important: ${[t && `the Korean text "${t}" must appear on the cake`, pt && `the Korean text "${pt}" must appear on the cake board`].filter(Boolean).join(', and ')} — spelled exactly, every character clear. Do not add any other words.`);
  return out.join('\n');
}

// 늘 글씨를 잘 쓰는 순서: gemini-3-pro-image 먼저 → (시간 초과 · 연결 끊김 · 실패면) gemini-3.1-flash-image 로 한 번 더
const MAKE_MODELS = ['gemini-3-pro-image', 'gemini-3.1-flash-image'];
export async function makeCakeImage({ cat, image = null, text = '', request = '', opts = {}, onStatus }) {
  const t0 = Date.now();
  // 구글 제미나이로만 — 키가 없으면 연결하라고 알려 준다
  const geminiKey = cleanKey(getState().settings?.geminiKey);
  if (!geminiKey) throw new AiError('구글 제미나이 키를 먼저 연결해 주세요 (내 계정 › 지도·AI 연결)', { step: AI_STEP.key, nokey: true, ms: 0 });
  const o = { ...MAKE_DEFAULT, ...opts };
  const phone = isPhone();
  // 손님 사진: 휴대폰이면 768px · 품질 0.85 (보내는 양 줄이기)
  let input = null;
  if (image) {
    onStatus?.('사진을 읽는 중…');
    try { input = await fitImage(image, phone ? { max: 768, q: 0.85 } : { max: 1024, q: 0.9 }); }
    catch (e) { throw new AiError(BAD_PHOTO, { step: AI_STEP.read, raw: errLine(e), ms: Date.now() - t0 }); }
  }
  const meta = { mode: 'make', cat: cat.id, opts: { design: cat.design || 'simple', styles: cat.styles || [], shape: o.shape, size: o.size, cream: o.cream, toppings: o.toppings } };
  // 실물 레터링 케이크 스타일 참고 사진 (public/style-refs · 못 읽으면 빼고 진행) — 휴대폰이면 1장만 512px
  const refList = phone ? refsFor(cat.id).slice(0, 1) : refsFor(cat.id);
  const refs = (await Promise.all(refList.map((r) => fitImage(`${import.meta.env.BASE_URL}style-refs/${r.file}`, phone ? { max: 512, q: 0.85 } : { max: 640, q: 0.85 }).catch(() => null)))).filter(Boolean);
  onStatus?.('글귀까지 넣어 그리는 중… (20~40초)');
  const g = await gemini(geminiKey, cakePrompt(cat, { text, request, hasImage: !!input, opts: o, refCount: refs.length }), [input, ...refs].filter(Boolean), '1:1', MAKE_MODELS, { onStatus, t0 });
  onStatus?.('사진을 받는 중…');
  let src;
  try { src = await fitImage(g.img, { max: 900 }); }
  catch (e) { throw new AiError('만든 사진을 이 기기에서 열지 못했어요', { step: AI_STEP.decode, raw: errLine(e), model: g.model, ms: Date.now() - t0 }); }
  return { pic: savePic({ id: 'my-' + uid(), src, at: Date.now(), ...meta, engine: 'gemini' }), engine: 'gemini', model: g.model, ms: Date.now() - t0 };
}
// 지금 쓸 수 있는 엔진 설명
export function engineInfo(settings = getState().settings || {}) {
  if (cleanKey(settings.geminiKey)) return { name: '구글 제미나이', sub: '키 연결됨 · 가장 정확해요' };
  if (settings.hfToken) return { name: '무료 AI (FLUX)', sub: '허깅페이스 토큰 연결됨 · 하루 사용량이 넉넉해요' };
  return { name: '무료 AI (FLUX)', sub: '하루 몇 번 무료 · 다 쓰면 무료 대기열(10~20분)로 만들어요' };
}
