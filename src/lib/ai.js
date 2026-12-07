// AI 기능 (선택). 설정에 Claude API 키를 넣으면 진짜 AI가 동작하고,
// 키가 없으면 기기 안의 규칙 기반 분석으로 대신한다. 키는 이 기기(localStorage)에만 저장된다.
import { SIZES, SHAPES, DESIGNS, FLAVORS, RICE_FLAVORS, CREAMS, TEXT_COLORS, TOPPINGS, EXTRAS, STYLES } from '../data/catalog.js';
import { ymd, today, addDays, DOW } from './util.js';

const MODEL = 'claude-opus-5-5';
export class AIError extends Error {}
let SDK = null;
async function sdk() { if (!SDK) SDK = (await import('@anthropic-ai/sdk')).default; return SDK; }

export async function askClaude({ key, system, content, schema, effort = 'low' }) {
  if (!key) throw new AIError('설정에서 Claude API 키를 넣으면 AI 기능을 쓸 수 있어요.');
  const Anthropic = await sdk();
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 120000 });
  let res;
  try {
    res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // 안전 정책으로 거절될 때 서버가 다른 모델로 자동 재시도
      output_config: schema ? { effort, format: { type: 'json_schema', schema } } : { effort },
      system,
      messages: [{ role: 'user', content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AIError('API 키가 맞지 않아요. 설정에서 키를 다시 확인해 주세요.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AIError('이 키로는 쓸 수 없는 기능이에요.');
    if (e instanceof Anthropic.RateLimitError) throw new AIError('요청이 많아 잠시 막혔어요. 조금 뒤에 다시 해 주세요.');
    if (e instanceof Anthropic.BadRequestError) throw new AIError('요청이 거절됐어요: ' + String(e.message || '').slice(0, 140));
    if (e instanceof Anthropic.APIConnectionError) throw new AIError('인터넷 연결을 확인해 주세요.');
    if (e instanceof Anthropic.APIError) throw new AIError(`AI 서버 오류(${e.status ?? '?'})가 났어요. 잠시 뒤 다시 해 주세요.`);
    throw new AIError('AI 호출에 실패했어요.');
  }
  if (res.stop_reason === 'refusal') throw new AIError('AI가 이 요청은 처리하지 않았어요.');
  if (res.stop_reason === 'max_tokens') throw new AIError('AI 응답이 너무 길어 끊겼어요. 다시 해 주세요.');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!schema) return text.trim();
  try { return JSON.parse(text); } catch { throw new AIError('AI 응답을 읽지 못했어요. 다시 해 주세요.'); }
}

const ids = (list) => list.map((x) => x.id);
const b64 = (dataURL) => ({ type: 'image', source: { type: 'base64', media_type: dataURL.slice(5, dataURL.indexOf(';')), data: dataURL.slice(dataURL.indexOf(',') + 1) } });

// 1) 케이크 사진 분석
const PHOTO_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_cake', 'shape', 'size_guess', 'cream_colors', 'styles', 'design', 'toppings', 'lettering_text', 'needs_owner_check', 'summary_ko'],
  properties: {
    is_cake: { type: 'boolean' },
    shape: { type: 'string', enum: ['round', 'heart', 'square', 'unknown'] },
    size_guess: { type: 'string', enum: [...ids(SIZES), 'unknown'] },
    cream_colors: { type: 'array', items: { type: 'string', enum: ids(CREAMS) } },
    styles: { type: 'array', items: { type: 'string', enum: ids(STYLES) } },
    design: { type: 'string', enum: ids(DESIGNS) },
    toppings: { type: 'array', items: { type: 'string', enum: [...ids(TOPPINGS), ...ids(EXTRAS)] } },
    lettering_text: { type: 'string' },
    needs_owner_check: { type: 'array', items: { type: 'string' } },
    summary_ko: { type: 'string' },
  },
};
export async function aiAnalyzePhoto(key, dataURL) {
  return askClaude({
    key, effort: 'medium', schema: PHOTO_SCHEMA,
    system: '너는 한국 커스텀·레터링 케이크 주문을 돕는 분석가야. 사진 속 케이크를 보고 주문서 항목으로 정리해. 보이지 않는 것은 추측하지 말고 비워 둬. 저작권 캐릭터·로고·사람 얼굴 사진이 있으면 needs_owner_check에 한국어로 적어. summary_ko는 존댓말 한두 문장.',
    content: [b64(dataURL), { type: 'text', text: '이 케이크 사진을 주문서 항목으로 정리해 주세요. 케이크가 아니면 is_cake=false.' }],
  });
}

// 2) 한 줄 요청 → 주문서 옵션
const ORDER_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['size', 'shape', 'design', 'cream', 'flavor', 'text', 'text_color', 'toppings', 'extras', 'date', 'time', 'request', 'unsure'],
  properties: {
    size: { type: 'string', enum: [...ids(SIZES), 'none'] },
    shape: { type: 'string', enum: [...ids(SHAPES), 'none'] },
    design: { type: 'string', enum: [...ids(DESIGNS), 'none'] },
    cream: { type: 'string', enum: [...ids(CREAMS), 'none'] },
    flavor: { type: 'string', enum: [...ids(FLAVORS), ...ids(RICE_FLAVORS), 'none'] },
    text: { type: 'string' },
    text_color: { type: 'string', enum: [...ids(TEXT_COLORS), 'none'] },
    toppings: { type: 'array', items: { type: 'string', enum: ids(TOPPINGS) } },
    extras: { type: 'array', items: { type: 'string', enum: ids(EXTRAS) } },
    date: { type: 'string' },
    time: { type: 'string' },
    request: { type: 'string' },
    unsure: { type: 'array', items: { type: 'string' } },
  },
};
export async function aiParseOrder(key, sentence) {
  const t = today();
  return askClaude({
    key, schema: ORDER_SCHEMA,
    system: `너는 케이크 주문서 작성 도우미야. 손님의 한 줄 요청을 주문서 항목으로 바꿔. 오늘은 ${ymd(t)} (${DOW[t.getDay()]}요일). 날짜는 YYYY-MM-DD, 시간은 HH:MM(24시간). 말하지 않은 항목은 'none' 또는 빈 문자열. 케이크 위 문구는 따옴표 안의 말이나 '…라고 써 줘' 같은 부분만 text에 넣어. 애매한 것은 unsure에 한국어로.`,
    content: [{ type: 'text', text: sentence }],
  });
}

// 2-0) 카톡 주문 글 → 주문서 칸 (사장님 '카톡 주문 붙여넣기')
const KAKAO_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['name', 'phone', 'date', 'time', 'size', 'flavor', 'cream', 'text', 'plate_text', 'candles', 'allergy', 'request'],
  properties: {
    name: { type: 'string' }, phone: { type: 'string' }, date: { type: 'string' }, time: { type: 'string' },
    size: { type: 'string', enum: [...ids(SIZES), 'none'] },
    flavor: { type: 'string', enum: [...ids(FLAVORS), ...ids(RICE_FLAVORS), 'none'] },
    cream: { type: 'string', enum: [...ids(CREAMS), 'none'] },
    text: { type: 'string' }, plate_text: { type: 'string' }, candles: { type: 'string' }, allergy: { type: 'string' }, request: { type: 'string' },
  },
};
export async function aiParseKakao(key, message) {
  const t = today();
  const r = await askClaude({
    key, schema: KAKAO_SCHEMA,
    system: `너는 케이크 가게 사장님의 주문 정리 도우미야. 손님이 카톡으로 보낸 주문 글을 주문서 칸으로 나눠. 오늘은 ${ymd(t)} (${DOW[t.getDay()]}요일). 날짜는 YYYY-MM-DD, 시간은 HH:MM(24시간). text는 케이크 위에 쓰는 문구, plate_text는 케이크 아래 판(접시)에 쓰는 문구. candles는 초 종류와 개수를 짧게(예: 큰 초 2개, 작은 초 5개). 글에 없는 칸은 빈 문자열 또는 'none'. 추측해서 채우지 마.`,
    content: [{ type: 'text', text: message }],
  });
  const v = (x) => (x && x !== 'none' ? x : '');
  return { name: v(r.name), phone: v(r.phone), date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '', time: /^\d{2}:\d{2}$/.test(r.time) ? r.time : '', size: v(r.size), flavor: v(r.flavor), cream: v(r.cream), text: v(r.text), plateText: v(r.plate_text), candles: v(r.candles), allergy: v(r.allergy), request: v(r.request) };
}

// 2-1) 말로 찾기: "영통 근처 4만원대 캐릭터 케이크" → 찾기 조건
const FIND_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['styles', 'budget_min', 'budget_max', 'gu', 'place', 'same_day', 'summary_ko'],
  properties: {
    styles: { type: 'array', items: { type: 'string', enum: ['lettering', 'photo', 'character', 'flower', 'rice', '3d', 'tiered'] } },
    budget_min: { type: 'integer' }, budget_max: { type: 'integer' },
    gu: { type: 'string', enum: ['영통구', '권선구', '팔달구', '장안구', 'none'] },
    place: { type: 'string' },
    same_day: { type: 'boolean' },
    summary_ko: { type: 'string' },
  },
};
export async function aiParseFind(key, sentence) {
  return askClaude({
    key, schema: FIND_SCHEMA,
    system: '너는 수원시 커스텀 케이크 가게 찾기 도우미야. 손님의 말을 찾기 조건으로 바꿔. styles: 레터링=lettering, 사진=photo, 그림·캐릭터(산리오 등)=character, 꽃·앙금=flower, 떡케이크=rice, 입체·피규어=3d, 2단=tiered. 예산은 원 단위(없으면 0, 0). "4만원대"는 40000~49999. gu는 수원의 구 이름을 말했을 때만, 아니면 none. place는 동네·역 이름(없으면 빈 문자열). same_day는 당일·오늘·급함일 때 true. summary_ko는 "이렇게 이해했어요: …" 형태의 존댓말 한 문장.',
    content: [{ type: 'text', text: sentence }],
  });
}

// 3) 가격표 사진 → 가격표
const MENU_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['mini', 'h1', 'h2', 'h3', 'heart', 'square', 'addons', 'notes'],
  properties: {
    mini: { type: 'integer' }, h1: { type: 'integer' }, h2: { type: 'integer' }, h3: { type: 'integer' },
    heart: { type: 'integer' }, square: { type: 'integer' },
    addons: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'price'], properties: { name: { type: 'string' }, price: { type: 'integer' } } } },
    notes: { type: 'string' },
  },
};
// 12/07: 사진뿐 아니라 사장님이 카톡으로 보내던 견적 글(텍스트)도 읽는다
export async function aiReadMenu(key, dataURL, text = '') {
  const content = [];
  if (dataURL) content.push(b64(dataURL));
  content.push({ type: 'text', text: text ? `사장님이 손님에게 카톡으로 보내던 견적 글이에요:\n"""\n${text.slice(0, 4000)}\n"""\n가격표로 정리해 주세요.` : '이 가격표를 정리해 주세요.' });
  return askClaude({
    key, effort: 'medium', schema: MENU_SCHEMA,
    system: '케이크 가게 가격표(사진, 또는 카톡으로 보낸 견적 글)를 읽어 숫자로 정리해. 사이즈: 미니(10~13cm, 도시락 크기 포함), 1호(15cm), 2호(18cm), 3호(21cm). 표에 없는 값은 0. 하트·사각 모양 추가금이 있으면 heart·square에. 나머지 추가 옵션(2단, 시트 변경, 크림 추가, 초, 레터링 추가, 조각 등)은 addons에 짧은 한국어 이름과 원 단위 정수로. 계좌번호·전화번호 같은 개인정보는 notes에 넣지 마.',
    content,
  });
}

// 키 없이: 카톡 견적 글에서 "1호 38,000원", "하트 +5천" 같은 줄을 읽는다
const wonOf = (s) => {
  let best = 0;
  for (const m of s.matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(만\s*원?|천\s*원?|원)?/g)) {
    const n = parseFloat(m[1].replace(/,/g, ''));
    const v = /만/.test(m[2] || '') ? n * 10000 : /천/.test(m[2] || '') ? n * 1000 : n >= 100 ? n : 0;
    best = Math.max(best, Math.round(v));
  }
  return best;
};
export function ruleReadMenu(text) {
  const r = { mini: 0, h1: 0, h2: 0, h3: 0, heart: 0, square: 0, addons: [], notes: '' };
  for (const raw of String(text || '').split(/\n|·|\/|,(?!\d{3})/)) {
    const line = raw.replace(/[-*•▶☑✔︎️]/g, ' ').trim();
    if (!line || /계좌|입금|은행|010-?\d/.test(line)) continue;
    const p = wonOf(line.replace(/^\s*[1-3]\s*호/, '').replace(/\d+\s*cm/i, ''));
    if (!p) continue;
    if (/도시락|미니/.test(line)) r.mini = r.mini || p;
    else if (/^\s*1\s*호/.test(line) || /\b1\s*호/.test(line)) r.h1 = r.h1 || p;
    else if (/2\s*호/.test(line)) r.h2 = r.h2 || p;
    else if (/3\s*호/.test(line)) r.h3 = r.h3 || p;
    else if (/하트/.test(line)) r.heart = p;
    else if (/사각|네모/.test(line)) r.square = p;
    else {
      const name = line.replace(/[+＋]?\s*(\d{1,3}(?:,\d{3})+\s*원?|\d+(?:\.\d+)?\s*(?:만|천)\s*원?|\d{3,}\s*원?|\d+\s*원)/g, '').replace(/[:：()（）추가금]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
      if (name.length >= 1) r.addons.push({ name, price: p });
    }
  }
  return r;
}

// 3-2) 12/07: 사장님이 말로 적은 수정 요청 → 주문서에서 바꿀 칸 (빈 값/0 = 그대로)
const CHANGE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['date', 'time', 'size', 'text', 'plateText', 'flavor', 'cream', 'request', 'price', 'msg'],
  properties: {
    date: { type: 'string', description: 'YYYY-MM-DD 또는 빈 값' }, time: { type: 'string', description: 'HH:MM (24시간) 또는 빈 값' },
    size: { type: 'string', enum: ['', ...ids(SIZES)] }, text: { type: 'string' }, plateText: { type: 'string' },
    flavor: { type: 'string', enum: ['', ...ids(FLAVORS), ...ids(RICE_FLAVORS)] }, cream: { type: 'string', enum: ['', ...ids(CREAMS)] },
    request: { type: 'string', description: '주문서 메모에 덧붙일 제작 메모 (없으면 빈 값)' },
    price: { type: 'integer', description: '바뀐 최종 금액(원). 말이 없으면 0' },
    msg: { type: 'string', description: '손님에게 보낼 짧고 친절한 존댓말 한두 문장' },
  },
};
export async function aiChangeOrder(key, o, words, price) {
  return askClaude({
    key, effort: 'low', schema: CHANGE_SCHEMA,
    system: `케이크 가게 사장님이 주문서를 어떻게 고칠지 말로 적었어. 지금 주문서와 비교해 바꿀 칸만 채우고 나머지는 빈 값(가격은 0)으로 둬. 오늘은 ${ymd(today())}. 사이즈 id: ${SIZES.map((z) => `${z.id}=${z.name}`).join(', ')}. 맛 id: ${[...FLAVORS, ...RICE_FLAVORS].map((f) => `${f.id}=${f.name}`).join(', ')}. 크림 id: ${CREAMS.map((c) => `${c.id}=${c.name}`).join(', ')}.`,
    content: [{ type: 'text', text: `지금 주문서: 픽업 ${o.date} ${o.time} · 사이즈 ${o.size} · 맛 ${o.flavor} · 크림 ${o.cream} · 문구 "${o.noText ? '' : o.text || ''}" · 판 문구 "${o.plateText || ''}" · 메모 "${o.request || ''}" · 금액 ${price || 0}원\n\n사장님이 적은 수정 내용: ${words}` }],
  });
}
// 키 없이: 날짜 · 시간 · 사이즈 · 문구 · 금액 정도만 읽는다
export function ruleChangeOrder(o, words) {
  const t = String(words || '');
  const r = { date: '', time: '', size: '', text: '', plateText: '', flavor: '', cream: '', request: '', price: 0, msg: '' };
  const y = (o.date || ymd(today())).slice(0, 4);
  const p2 = (n) => String(n).padStart(2, '0');
  let m;
  if ((m = t.match(/(\d{1,2})\s*[/월.]\s*(\d{1,2})\s*일?/))) r.date = `${y}-${p2(m[1])}-${p2(m[2])}`;
  else if (/내일/.test(t)) r.date = ymd(addDays(today(), 1));
  else if ((m = t.match(/(\d{1,2})\s*일/)) && !/\d\s*일\s*전/.test(t)) r.date = `${(o.date || ymd(today())).slice(0, 7)}-${p2(m[1])}`;
  if ((m = t.match(/(\d{1,2}):(\d{2})/))) r.time = `${p2(m[1])}:${m[2]}`;
  else if ((m = t.match(/(오전|오후|아침|저녁)?\s*(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?/))) {
    let h = +m[2]; if (/오후|저녁/.test(m[1] || '') && h < 12) h += 12; else if (!m[1] && h >= 1 && h <= 8) h += 12;
    r.time = `${p2(h)}:${m[3] === '반' ? '30' : p2(m[4] || 0)}`;
  }
  if (/도시락|미니/.test(t)) r.size = 'mini'; else if ((m = t.match(/([1-3])\s*호/))) r.size = 'h' + m[1];
  if ((m = t.match(/판\s*문구[를은는]?\s*[“"'‘]([^”"'’]+)[”"'’]/))) r.plateText = m[1];
  if ((m = t.match(/(?:^|[^판]\s*)문구[를은는]?\s*[“"'‘]([^”"'’]+)[”"'’]/))) r.text = m[1];
  if ((m = t.match(/(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/))) r.price = +m[1].replace(/,/g, '');
  else if ((m = t.match(/(\d+(?:\.\d+)?)\s*만\s*원?/))) r.price = Math.round(+m[1] * 10000);
  r.msg = t.trim().slice(0, 120);
  return r;
}

// 4) 가게 소개글
export async function aiWriteIntro(key, shop) {
  return askClaude({
    key,
    system: '한국 동네 케이크 공방의 앱 소개글을 써. 2문장, 70자 안팎, 따뜻하고 담백한 존댓말. 과장 광고 표현(최고, 1등 등)은 쓰지 마. 소개글만 출력.',
    content: [{ type: 'text', text: `가게 이름: ${shop.name}\n동네: ${shop.gu} ${shop.dong}\n잘하는 케이크: ${shop.styles.map((s) => STYLES.find((x) => x.id === s)?.name).join(', ')}\n분위기 키워드: ${shop.keywords || '따뜻함, 정성'}` }],
  });
}

// ── 키 없이 동작하는 규칙 기반 버전 ──
export function ruleIntro(shop) {
  const st = shop.styles.map((s) => STYLES.find((x) => x.id === s)?.name).filter(Boolean);
  const where = [shop.gu, shop.dong].filter(Boolean).join(' ');
  return `${where ? where + '에서 ' : ''}${st.slice(0, 2).join('·') || '커스텀'} 케이크를 만드는 ${shop.name || '작은 공방'}이에요. 미리보기로 고른 그대로, 하나하나 정성껏 만들어 드릴게요.`;
}

export function ruleParseOrder(text, { validDate } = {}) {
  const t = text.trim();
  const got = {}, said = [], unsure = [];
  let m;
  if (/도시락|미니/.test(t)) got.size = 'mini'; else if ((m = t.match(/([1-3])\s*호/))) got.size = 'h' + m[1];
  if (/하트/.test(t) && !/하트\s*도트/.test(t)) got.shape = 'heart'; else if (/사각|네모/.test(t)) got.shape = 'square'; else if (/원형|동그/.test(t)) got.shape = 'round';
  const cmap = [['hotpink', /진핑크|진한\s*분홍|핫핑크/], ['pink', /분홍|핑크/], ['lavender', /라벤더|보라/], ['sky', /하늘|파랑|블루|스카이/], ['butter', /노랑|옐로|버터/], ['mint', /민트|초록|그린/], ['peach', /피치|살구|주황/], ['navy', /네이비|남색/], ['cocoa', /코코아|갈색|브라운/], ['white', /흰|화이트|하얀/]];
  for (const [id, re] of cmap) if (re.test(t)) { got.cream = id; break; }
  const dmap = [['vintage', /빈티지|프릴|레이스/], ['flower', /꽃|플라워/], ['drip', /드립/], ['heartdots', /하트\s*도트|도트|땡땡이/], ['photo', /사진|포토/], ['character', /그림|캐릭터|곰돌이|강아지|고양이|일러스트/], ['simple', /심플|기본|깔끔/]];
  for (const [id, re] of dmap) if (re.test(t)) { got.design = id; break; }
  const fmap = [['choco', /초코(?!\s*드립)/], ['strawberry', /딸기\s*(맛|시트)/], ['earlgrey', /얼그레이/], ['oreo', /오레오/], ['blueberry', /블루베리/], ['creamcheese', /크림치즈/], ['vanilla', /바닐라/], ['baek', /백설기/], ['heuk', /흑임자/], ['pumpkin', /단호박/]];
  for (const [id, re] of fmap) if (re.test(t)) { got.flavor = id; break; }
  if ((m = t.match(/["'“”‘’「『]([^"'“”‘’」』]{1,40})["'“”‘’」』]/))) got.text = m[1].trim();
  else if ((m = t.match(/(?:문구는?|글씨는?)\s*[:：]?\s*([^,.]+?)\s*(?:라고|로|으로)?\s*(?:써|적어|넣어)/))) got.text = m[1].trim();
  const tops = [];
  if (/체리/.test(t)) tops.push('cherry');
  if (/생딸기|딸기\s*(올|토핑|장식)/.test(t)) tops.push('strawberry');
  if (/스프링클/.test(t)) tops.push('sprinkle');
  if (/진주|펄/.test(t)) tops.push('pearl');
  if (/리본/.test(t)) tops.push('ribbon');
  if (/생화/.test(t)) tops.push('freshflower');
  if (/마카롱/.test(t)) tops.push('macaron');
  if (tops.length) got.toppings = tops;
  const exs = [];
  if (/숫자\s*초/.test(t)) exs.push('numcandle'); else if (/초\s*(도|넣|꽂|주)|생일\s*초|캔들/.test(t)) exs.push('candle');
  if (/토퍼/.test(t)) exs.push('topper');
  if (/판\s*문구|판에/.test(t)) exs.push('plate');
  if (/카드|편지/.test(t)) exs.push('card');
  if (/보냉/.test(t)) exs.push('icebag');
  if (exs.length) got.extras = exs;
  // 날짜
  const t0 = today();
  let target = null;
  if (/오늘/.test(t)) target = 0; else if (/모레/.test(t)) target = 2; else if (/내일/.test(t)) target = 1;
  else if ((m = t.match(/(다음\s*주)?\s*(월|화|수|목|금|토|일)요일/))) { const wd = DOW.indexOf(m[2]); let diff = (wd - t0.getDay() + 7) % 7; if (diff === 0) diff = 7; if (m[1] && diff < 7) diff += 7; target = diff; }
  else if ((m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/))) { const d = new Date(t0.getFullYear(), +m[1] - 1, +m[2]); if (d < t0) d.setFullYear(d.getFullYear() + 1); target = Math.round((d - t0) / 864e5); }
  if (target != null) {
    const key = ymd(addDays(t0, target));
    if (!validDate || validDate(key)) got.date = key; else unsure.push('고른 날짜는 주문 마감·휴무라 다른 날을 골라 주세요');
  }
  if ((m = t.match(/(오전|오후)?\s*(\d{1,2})\s*시(\s*반)?/))) { let hh = +m[2]; if ((m[1] === '오후' || (!m[1] && hh < 9)) && hh < 12) hh += 12; got.time = `${String(hh).padStart(2, '0')}:${m[3] ? '30' : '00'}`; }
  if (/알레르기|알러지/.test(t)) unsure.push('알레르기 내용은 요청사항에 자세히 적어 주세요');
  if (/캐릭터|로고|똑같이/.test(t)) unsure.push('그림·캐릭터는 사장님이 가능 여부를 확인해요');
  for (const [k, v] of Object.entries(got)) said.push(k === 'text' ? `문구 “${v}”` : k);
  return { got, unsure, count: Object.keys(got).length };
}

// 사진 분석 결과를 주문 옵션으로
export function photoToOptions(an) {
  const o = {};
  if (!an) return o;
  if (an.shape && an.shape !== 'unknown') o.shape = an.shape;
  if (an.size_guess && an.size_guess !== 'unknown') o.size = an.size_guess;
  if (an.design) o.design = an.design;
  const cream = an.cream_colors?.[0] || an.cream;
  if (cream) o.cream = cream;
  if (an.lettering_text) o.text = an.lettering_text;
  if (an.toppings?.length) {
    o.toppings = an.toppings.filter((x) => TOPPINGS.some((t) => t.id === x));
    o.extras = an.toppings.filter((x) => EXTRAS.some((t) => t.id === x));
  }
  return o;
}
