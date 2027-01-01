/**
 * 득근득근 — Gemini Flash 프록시 (Cloudflare Workers · 무료 플랜)
 * ------------------------------------------------------------------
 * 브라우저(index.html)에는 API 키를 절대 넣지 않는다. 이 워커가 env.GEMINI_API_KEY 시크릿으로
 * Google Gemini generateContent를 중계하고, 사용자(user)별 하루 50회 한도와
 * 공용 키 전체 합산 하루 500회(dailyBudget) 예산을 강제한다.
 *
 * 요청  : POST /  { "user": "도협", "model": "gemini-3.5-flash-lite", "body": <Gemini generateContent JSON> }
 * 응답  : Google 응답 본문 그대로 + 헤더 X-AI-Limit / X-AI-Remaining / X-AI-Total / X-AI-Budget
 * 사용량: GET /usage (또는 GET /?usage=1)
 *          → { date: "YYYY-MM-DD", total: 12, dailyBudget: 500, byUser: { "도협": 10, "성학": 2 } }
 *          횟수 통계만 반환한다(키·시크릿·요청 본문은 절대 포함하지 않는다).
 * CORS  : https://qkr29151202-png.github.io 만 허용
 * 한도  : RATE_KV 바인딩(있으면) · 없으면 워커 인스턴스 메모리 (날짜는 한국시간 KST)
 *          · 사용자별 키  ai:{날짜}:{user}  (하루 50회)
 *          · 전체 합산 키  total:{날짜}       (하루 500회 · 공용 API 키 일일 예산)
 *
 * 예비 키 폴백 (2027-01-01 추가):
 *   · 1차 env.GEMINI_API_KEY 호출이 429(한도 초과)·503/5xx·네트워크 오류이면 env.GEMINI_API_KEY_2 로 같은 모델 레이스를 한 번 더 시도한다.
 *   · GET /usage 에 backupKeyConfigured(불리언) · backupUsedToday(오늘 예비 키로 성공한 요청 수)만 노출한다(키 값 없음).
 *   · 응답 헤더 X-AI-Key(1|2, 진단용 · 브라우저 비노출)로 실제 응답 키를 표시한다.
 *
 * 식품영양 DB 조회 (2026-12-30 추가):
 *   요청  : GET /food-search?q=<검색어>&scope=<auto|kr|global>  (POST /food-search { "q", "scope" } 도 지원)
 *   응답  : { ok, query, scope, source, sourceKey, count, items: [정규화 항목...], tried, warnings }
 *   국내  : 식약처 식품영양성분DB (data.go.kr FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03) · env.DATA_GO_KR_API_KEY 시크릿
 *          · Cloudflare fetch()가 apis.data.go.kr로 간헐적 hang을 보여 cloudflare:sockets TLS 직결 GET을 1순위, fetch() hedged 요청을 2순위로 쓴다
 *   해외  : Open Food Facts (world.openfoodfacts.org/cgi/search.pl)
 *   자동  : 한글 검색어 → 식약처 먼저, 0건이면 Open Food Facts · 영문 검색어 → Open Food Facts 먼저, 0건이면 식약처
 *   시크릿 키 값은 어떤 응답·로그에도 넣지 않는다.
 */

import { connect } from 'cloudflare:sockets';

const ALLOWED_ORIGINS = ['https://qkr29151202-png.github.io'];
const DAILY_LIMIT = 50;
const DAILY_BUDGET = 500; // 공용 API 키 전체 합산 하루 상한 — 관리자(도협) 홈 화면 게이지 기준
// 2026-12-30 모델 이중화: 무료 한도 500회/일·15 RPM인 Flash-Lite 두 모델만 쓴다(gemini-2.5-flash는 404로 내려감).
// 구간마다 느려지는 모델이 바뀌어서(실측 3.5가 6초대일 때 3.1은 1초대) 두 모델을 동시에 호출해 먼저 성공한 응답을 쓴다.
const GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const ALLOWED_MODELS = [GEMINI_PRIMARY_MODEL, GEMINI_FALLBACK_MODEL];
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_BODY_CHARS = 4500000; // 사진 1장(768px JPEG ≈ 100~300KB base64) + 텍스트 여유
const KV_TTL = 172800; // 2일 뒤 자동 만료

// ---------- 식품영양 DB 조회 상수 (2026-12-30) ----------
const MFDS_ENDPOINT = 'https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03';
const OFF_ENDPOINT = 'https://world.openfoodfacts.org/cgi/search.pl';
const FOOD_USER_AGENT = 'FitnessLogNutritionLookup/1.0'; // 해외(Open Food Facts) 요청 User-Agent — 회사·제품명이 아니라 기능 이름만
const FOOD_PAGE_SIZE = 10; // 식약처 API 요청 행 수
const FOOD_MAX_ITEMS = 8;  // 응답으로 돌려주는 최대 항목 수
const FOOD_FETCH_TIMEOUT_MS = 7000;
const FOOD_CACHE_TTL_MS = 10 * 60 * 1000;
const FOOD_CACHE_MAX = 120;
const foodCache = new Map(); // key: scope + '\n' + 검색어(소문자) → { at, payload }

// KV(RATE_KV)가 없을 때 쓰는 인스턴스 메모리 카운터 — 콜드 스타트 때 초기화될 수 있다
const memoryCounts = new Map();

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.indexOf(origin) >= 0 ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-AI-Remaining, X-AI-Limit, X-AI-Total, X-AI-Budget',
    'Access-Control-Max-Age': '86400'
  };
}

function jsonRes(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {})
  });
}

function kstDate(nowMs) {
  return new Date(nowMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function userKey(date, user) { return 'ai:' + date + ':' + user; }
function totalKey(date) { return 'total:' + date; }
function backupUsedKey(date) { return 'backup:' + date; } // 예비 키(GEMINI_API_KEY_2)로 성공한 요청 수(2027-01-01)

async function readCount(env, key) {
  if (env && env.RATE_KV) {
    try {
      const raw = await env.RATE_KV.get(key);
      const n = parseInt(raw || '0', 10);
      return isFinite(n) && n > 0 ? n : 0;
    } catch (e) { /* KV 오류 → 메모리로 폴백 */ }
  }
  return memoryCounts.get(key) || 0;
}

async function writeCount(env, key, n) {
  const val = String(Math.max(0, Math.round(n)));
  if (env && env.RATE_KV) {
    try {
      await env.RATE_KV.put(key, val, { expirationTtl: KV_TTL }); // 2일 뒤 자동 만료
      return;
    } catch (e) { /* KV 오류 → 메모리에도 기록 */ }
  }
  memoryCounts.set(key, Number(val));
  if (memoryCounts.size > 2000) {
    const keys = Array.from(memoryCounts.keys());
    for (const k of keys.slice(0, keys.length - 1000)) memoryCounts.delete(k);
  }
}

// 날짜별 사용자 카운터(ai:{날짜}:{user})를 모아 { user: 횟수 } 로 돌려준다
async function listByUser(env, date) {
  const prefix = 'ai:' + date + ':';
  const out = {};
  if (env && env.RATE_KV) {
    try {
      let cursor;
      for (;;) {
        const res = await env.RATE_KV.list({ prefix: prefix, cursor: cursor });
        const keys = (res && res.keys) || [];
        for (let i = 0; i < keys.length; i++) {
          const name = keys[i] && keys[i].name;
          if (!name || name.indexOf(prefix) !== 0) continue;
          const user = name.slice(prefix.length);
          if (!user) continue;
          const raw = await env.RATE_KV.get(name);
          const n = parseInt(raw || '0', 10);
          if (isFinite(n) && n > 0) out[user] = n;
        }
        if (!res || res.list_complete || !res.cursor) break;
        cursor = res.cursor;
      }
      return out;
    } catch (e) { /* KV 오류 → 메모리로 폴백 */ }
  }
  memoryCounts.forEach(function (v, k) {
    if (k.indexOf(prefix) === 0) {
      const user = k.slice(prefix.length);
      if (user && v > 0) out[user] = v;
    }
  });
  return out;
}

// 전체 합산 카운터(total:{날짜})를 읽는다. 키가 아직 없으면(이 기능 배포 전 사용분)
// 사용자별 키 합계로 씨앗을 심어 total 과 byUser 가 서로 어긋나지 않게 한다.
async function readTotal(env, date) {
  const key = totalKey(date);
  if (env && env.RATE_KV) {
    try {
      const raw = await env.RATE_KV.get(key);
      if (raw != null) {
        const n = parseInt(raw, 10);
        return isFinite(n) && n > 0 ? n : 0;
      }
      const byUser = await listByUser(env, date);
      let sum = 0;
      Object.keys(byUser).forEach(function (u) { sum += byUser[u]; });
      if (sum > 0) {
        try { await env.RATE_KV.put(key, String(sum), { expirationTtl: KV_TTL }); } catch (e) {}
      }
      return sum;
    } catch (e) { /* KV 오류 → 메모리로 폴백 */ }
  }
  return memoryCounts.get(key) || 0;
}

async function usagePayload(env) {
  const date = kstDate(Date.now());
  const byUser = await listByUser(env, date);
  let sum = 0;
  Object.keys(byUser).forEach(function (u) { sum += byUser[u]; });
  let total = await readCount(env, totalKey(date));
  if (total < sum) total = sum; // total 키가 생기기 전·KV 지연 시에도 사용자별 합과 어긋나지 않게
  const backupUsedToday = await readCount(env, backupUsedKey(date));
  return {
    date: date, total: total, dailyBudget: DAILY_BUDGET, byUser: byUser,
    backupKeyConfigured: !!(env && env.GEMINI_API_KEY_2), // 키 값은 절대 넣지 않는다(설정 여부만)
    backupUsedToday: backupUsedToday // 오늘 예비 키로 성공한 요청 수(0이면 1번 키만 사용)
  };
}

// ============================================================
// 식품영양 DB 조회 — 식약처 식품영양성분DB + Open Food Facts (2026-12-30)
// ============================================================
// Cloudflare Workers의 fetch()가 apis.data.go.kr로 갈 때 간헐적으로 무한 대기/522를 돌려줘서(실측)
// 같은 TLS 연결을 cloudflare:sockets로 직접 열어 HTTP/1.1 GET을 보내는 대체 경로를 둔다.
// 바이트 배열에서 chunked 본문을 조립한다(청크 크기는 바이트 단위 — UTF-8 한글 문자 수와 다르다)
function decodeChunkedBytes(buf, start, ascii) {
  const parts = [];
  let i = start;
  for (;;) {
    const j = ascii.indexOf('\r\n', i);
    if (j < 0) break;
    const size = parseInt(ascii.slice(i, j).split(';')[0].trim(), 16);
    if (!isFinite(size) || size <= 0) break;
    parts.push(buf.subarray(j + 2, j + 2 + size));
    i = j + 2 + size + 2;
  }
  const total = parts.reduce(function (s, p) { return s + p.length; }, 0);
  const out = new Uint8Array(total);
  let off = 0;
  parts.forEach(function (p) { out.set(p, off); off += p.length; });
  return out;
}
async function socketHttpsGetJson(host, pathWithQuery, timeoutMs) {
  const sock = connect({ hostname: host, port: 443 }, { secureTransport: 'starttls' });
  const tls = sock.startTls({ expectedServerHostname: host });
  const writer = tls.writable.getWriter();
  await writer.write(new TextEncoder().encode(
    'GET ' + pathWithQuery + ' HTTP/1.1\r\nHost: ' + host + '\r\nAccept: application/json\r\nConnection: close\r\n\r\n'
  ));
  try { writer.releaseLock(); } catch (e) {}
  const reader = tls.readable.getReader();
  const chunks = [];
  const timer = setTimeout(function () { try { reader.cancel(); } catch (e) {} try { sock.close(); } catch (e) {} }, timeoutMs || 6000);
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value && chunk.value.length) chunks.push(chunk.value);
    }
  } finally {
    clearTimeout(timer);
    try { sock.close(); } catch (e) {}
  }
  const totalLen = chunks.reduce(function (s, c) { return s + c.length; }, 0);
  const buf = new Uint8Array(totalLen);
  let poff = 0;
  chunks.forEach(function (c) { buf.set(c, poff); poff += c.length; });
  const ascii = new TextDecoder('latin1').decode(buf);
  const st = ascii.search(/HTTP\/1\.[01] \d{3}/);
  if (st < 0) throw new Error('socket_bad_response');
  const sep = ascii.indexOf('\r\n\r\n', st);
  if (sep < 0) throw new Error('socket_bad_response');
  const head = ascii.slice(st, sep);
  if (!/^HTTP\/1\.[01] 200/.test(head)) throw new Error('socket_http_' + ((head.match(/^HTTP\/1\.[01] (\d+)/) || [])[1] || 'err'));
  let bodyBytes = buf.subarray(sep + 4);
  if (/transfer-encoding:\s*chunked/i.test(head)) bodyBytes = decodeChunkedBytes(buf, sep + 4, ascii);
  let json = null;
  try { json = JSON.parse(new TextDecoder('utf-8').decode(bodyBytes)); } catch (e) { json = null; }
  if (!json) throw new Error('socket_bad_json');
  return json;
}
function foodNumField(v) {
  if (v == null) return null;
  const s = String(v).replace(/,/g, '').trim();
  if (!s) return null;
  const n = Number(s);
  if (!isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

// '100g' · '300.000mL' · '1개(30g)' 같은 기준량/중량 문자열 → { value, unit }
function foodParseAmount(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return null;
  const m = s.match(/([\d,.]+)\s*(kg|g|mL|ml|L|l|개|봉|포|컵|조각|알|장|병|캔)/);
  if (!m) return null;
  let v = Number(m[1].replace(/,/g, ''));
  if (!isFinite(v) || v <= 0) return null;
  let unit = m[2].toLowerCase();
  if (unit === 'kg') { v *= 1000; unit = 'g'; } else if (unit === 'g') { unit = 'g'; }
  else if (unit === 'l') { v *= 1000; unit = 'ml'; } else if (unit === 'ml') { unit = 'ml'; }
  return { value: Math.round(v * 100) / 100, unit: unit };
}

// 식약처 식품영양성분DB 1건 정규화 — AMT_NUM*는 SERVING_SIZE(기준량, 보통 100g/100mL)당 값이다.
// AMT_NUM1=열량 kcal · AMT_NUM3=단백질 g · AMT_NUM4=지방 g · AMT_NUM6=탄수화물 g · AMT_NUM7=당류 g · AMT_NUM13=나트륨 mg
function normKrFood(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.FOOD_NM_KR || '').trim();
  if (!name) return null;
  const basisRaw = String(raw.SERVING_SIZE || '').trim();
  const basisAmt = foodParseAmount(basisRaw) || { value: 100, unit: 'g' };
  const basisVal = basisAmt.value > 0 ? basisAmt.value : 100;
  const scale = 100 / basisVal; // 기준량당 값 → 100g(100mL)당 값
  const rawVals = {
    kcal: foodNumField(raw.AMT_NUM1),
    carb: foodNumField(raw.AMT_NUM6),
    protein: foodNumField(raw.AMT_NUM3),
    fat: foodNumField(raw.AMT_NUM4),
    sugar: foodNumField(raw.AMT_NUM7),
    sodium: foodNumField(raw.AMT_NUM13)
  };
  const per100 = {};
  Object.keys(rawVals).forEach(function (k) {
    const v = rawVals[k];
    per100[k] = v == null ? null : Math.round(v * scale * 100) / 100;
  });
  const totalRaw = String(raw.Z10500 || raw.FOOD_WEIGHT || '').trim(); // 총중량(총 내용량)
  const totalAmt = foodParseAmount(totalRaw);
  const servingRaw = String(raw.NUTRI_AMOUNT_SERVING || '').trim(); // 1회 섭취참고량 안내
  const servingAmt = foodParseAmount(servingRaw);
  const catParts = [];
  if (raw.DB_GRP_NM) catParts.push(String(raw.DB_GRP_NM).trim());
  if (raw.DB_CLASS_NM) catParts.push(String(raw.DB_CLASS_NM).trim());
  if (raw.FOOD_CAT1_NM) catParts.push(String(raw.FOOD_CAT1_NM).trim());
  return {
    source: '식약처 DB', sourceKey: 'kr',
    id: String(raw.FOOD_CD || raw.NUM || '').trim(),
    name: name.slice(0, 120),
    brand: String(raw.MAKER_NM || '').trim().slice(0, 80),
    category: catParts.join(' / ').slice(0, 80),
    servingBasis: basisRaw || '100g',
    basisValue: basisAmt.value > 0 ? basisAmt.value : 100,
    basisUnit: basisAmt.unit || 'g',
    per100: per100,
    totalWeight: totalRaw.slice(0, 40),
    totalValue: totalAmt ? totalAmt.value : null,
    totalUnit: totalAmt ? totalAmt.unit : '',
    servingSize: servingRaw.slice(0, 80),
    servingValue: servingAmt ? servingAmt.value : null,
    servingUnit: servingAmt ? servingAmt.unit : ''
  };
}

// Open Food Facts 제품 1건 정규화 — nutriments 의 *_100g 값 사용
function normOffFood(p) {
  if (!p || typeof p !== 'object') return null;
  const name = String(p.product_name || p.product_name_en || p.generic_name || '').trim();
  const n = (p.nutriments && typeof p.nutriments === 'object') ? p.nutriments : {};
  let kcal = foodNumField(n['energy-kcal_100g']);
  if (kcal == null) {
    const kj = foodNumField(n['energy_100g']);
    if (kj != null) kcal = Math.round((kj / 4.184) * 100) / 100;
  }
  let sodium = foodNumField(n['sodium_100g']);
  if (sodium != null) sodium = Math.round(sodium * 1000 * 100) / 100; // g → mg
  if (sodium == null) {
    const salt = foodNumField(n['salt_100g']);
    if (salt != null) sodium = Math.round((salt / 2.5) * 1000 * 100) / 100;
  }
  const per100 = {
    kcal: kcal,
    carb: foodNumField(n['carbohydrates_100g']),
    protein: foodNumField(n['proteins_100g']),
    fat: foodNumField(n['fat_100g']),
    sugar: foodNumField(n['sugars_100g']),
    sodium: sodium
  };
  if (!name) return null;
  if (per100.kcal == null && per100.carb == null && per100.protein == null && per100.fat == null) return null; // 영양값 없는 제품 제외
  const totalRaw = String(p.quantity || '').trim();
  const totalAmt = foodParseAmount(totalRaw);
  const servingRaw = String(p.serving_size || '').trim();
  const servingAmt = foodParseAmount(servingRaw);
  let servingVal = servingAmt ? servingAmt.value : null;
  if (servingVal == null) {
    const sq = foodNumField(p.serving_quantity);
    if (sq != null && sq > 0) servingVal = sq;
  }
  const brands = String(p.brands || '').trim();
  return {
    source: 'Open Food Facts', sourceKey: 'global',
    id: String(p.code || '').trim(),
    name: name.slice(0, 120),
    brand: brands.slice(0, 80),
    category: Array.isArray(p.categories) ? p.categories.slice(0, 2).join(' / ').slice(0, 80) : String(p.categories || '').split(',')[0].trim().slice(0, 80),
    servingBasis: '100g',
    basisValue: 100, basisUnit: 'g',
    per100: per100,
    totalWeight: totalRaw.slice(0, 40),
    totalValue: totalAmt ? totalAmt.value : null,
    totalUnit: totalAmt ? totalAmt.unit : '',
    servingSize: servingRaw.slice(0, 80),
    servingValue: servingVal,
    servingUnit: servingAmt ? servingAmt.unit : '',
    url: p.code ? ('https://world.openfoodfacts.org/product/' + encodeURIComponent(String(p.code))) : ''
  };
}

// 식약처 검색 결과 정렬 — 정확 일치 > 접두 > 포함, 상용제품 우선, 짧은 이름 우선
function rankKrFoods(items, q) {
  const qn = String(q || '').replace(/\s+/g, '').toLowerCase();
  const scored = [];
  (items || []).forEach(function (it, idx) {
    const n = it.name.replace(/\s+/g, '').toLowerCase();
    let score = 0;
    if (qn && n === qn) score += 1000;
    else if (qn && n.indexOf(qn) === 0) score += 400;
    else if (qn && n.indexOf(qn) >= 0) score += 200;
    if (it.category.indexOf('상용제품') >= 0) score += 60;
    score -= Math.min(80, Math.max(0, n.length - qn.length) * 4);
    scored.push({ it: it, score: score, idx: idx });
  });
  scored.sort(function (a, b) { return (b.score - a.score) || (a.idx - b.idx); });
  const seen = {};
  const out = [];
  for (let i = 0; i < scored.length && out.length < FOOD_MAX_ITEMS; i++) {
    const it = scored[i].it;
    const pk = [it.name, it.brand, it.per100.kcal, it.totalWeight].join('|');
    if (seen[pk]) continue;
    seen[pk] = true;
    out.push(it);
  }
  return out;
}

// ============================================================
// 한국 카페·프랜차이즈 줄임말·오타·신상 메뉴 사전 (2027-01-01)
// ============================================================
// "스초샹"·"크초생"·"아아" 같은 줄임말·오타를 식약처 DB가 가진 정식 메뉴명으로 바꿔 조회 적중률을 올린다.
// FOOD_DICT 는 식약처 DB에 아직 없는 신상 메뉴라 브랜드 공식 수치를 내장해 두고 DB 조회 없이 즉시 돌려준다.
// 별칭은 "줄임말만 남는 검색어"(브랜드·수량·조각 같은 꾸밈말 제외)일 때만 적용한다 — '더블빅맥'·'기네스와퍼'처럼
// 다른 정식 메뉴 이름 안에 우연히 들어 있는 경우는 건드리지 않는다.
const FOOD_ALIAS_FILLER_RE = /(투썸플레이스|투썸|스타벅스|메가커피|메가엠지씨|메가|컴포즈커피|컴포즈|이디야|빽다방|맥도날드|버거킹|맘스터치|던킨도너츠|던킨|파리바게뜨|뚜레쥬르|크리스피크림|배스킨라빈스|베라|설빙|할리스|탐앤탐스|파스쿠찌|엔제리너스|케이크|조각|한조각|두조각|한개|두개|한판|반판|한입|세트|사이즈|레귤러|라지|라떼|아이스|핫|따뜻한|차가운|먹었어|먹음|먹었다|마셨어|마심|샀어|샀음|분의|개입|\d+|\/|개|판|입|잔|병|봉|팩)/g;
const FOOD_ALIAS_RULES = [
  // 투썸 크림탑 스초생(2026-11 신상, '크초생') — '스초생' 일반 규칙보다 먼저 본다
  { keys: ['크림탑스초생', '크림탑스초샹', '크림탑스초센', '크초생', '크초샹', '크초센'], canonical: '투썸플레이스 크림탑 스초생', dictKey: 'creamtop' },
  // 투썸 스초생 변형(떠먹는·파티팩)은 각자 정식명으로
  { keys: ['떠먹는스초생', '떠먹는스초샹'], canonical: '떠먹는스트로베리초콜릿생크림', dictKey: '' },
  { keys: ['파티팩스초생', '파티팩스초샹'], canonical: '파티팩스트로베리초콜릿생크림', dictKey: '' },
  // 모델이 처음부터 정식명 '스트로베리초콜릿생크림'으로 넘긴 경우도 식약처 DB가 느리거나 흔들릴 때 바로 사전값을 쓴다
  { keys: ['스트로베리초콜릿생크림'], canonical: '스트로베리초콜릿생크림', dictKey: 'strawberry' },
  // 스초생 / 스초샹 / 스초센(오타) → 투썸 스트로베리 초콜릿 생크림('스초생사각케이크'는 '사각'이 남아 제외된다)
  { keys: ['스초생', '스초샹', '스초센', '스초샌', '스초상'], canonical: '스트로베리초콜릿생크림', dictKey: 'strawberry' },
  // 카페·버거 줄임말
  { keys: ['디카아아', '디카아메리카노', '디카페인아아'], canonical: '디카페인아메리카노', dictKey: '' },
  { keys: ['아아', '아아아'], canonical: '아이스아메리카노', dictKey: '' },
  { keys: ['뜨아'], canonical: '아메리카노', dictKey: '' },
  { keys: ['아바라'], canonical: '바닐라라떼', dictKey: '' },
  { keys: ['바라'], canonical: '바닐라라떼', dictKey: '' },
  { keys: ['자허블'], canonical: '자몽허니블랙티', dictKey: '' },
  { keys: ['아샷추'], canonical: '아샷추', dictKey: '' },
  { keys: ['불싸이버거', '불싸이'], canonical: '불싸이버거', dictKey: '' },
  { keys: ['싸이버거'], canonical: '싸이버거', dictKey: '' },
  { keys: ['빅맥'], canonical: '빅맥', dictKey: '' },
  { keys: ['와퍼'], canonical: '와퍼', dictKey: '' },
  { keys: ['더단백'], canonical: '더단백', dictKey: '' }
];
// 브랜드 공식 발표 수치를 내장한 신상 메뉴 — 값은 2027-01-01 확인분(1판 총량에서 100g당으로 환산)
const FOOD_DICT = {
  creamtop: {
    source: '브랜드 공식', sourceKey: 'dict',
    id: 'dict-creamtop-strawberry',
    name: '투썸플레이스 크림탑 스초생(크초생)',
    brand: '투썸플레이스', category: '케이크 / 디저트',
    servingBasis: '100g', basisValue: 100, basisUnit: 'g',
    per100: { kcal: 259.5, carb: null, protein: 3.7, fat: null, sugar: 14.4, sodium: 70.7 },
    totalWeight: '919g', totalValue: 919, totalUnit: 'g',
    servingSize: '1/8조각(약 115g) 298 kcal', servingValue: 115, servingUnit: 'g',
    note: '투썸플레이스 공식(1판 919g): 2,385 kcal · 단백질 34g · 당류 132g · 포화지방 101g · 나트륨 650mg (총 탄수화물·총 지방은 공식 미공개). 1/8조각(약 115g) ≈ 298 kcal · 단 4.3g · 당 16.5g · 포화지방 12.6g · 나트륨 81mg.'
  },
  strawberry: {
    source: '식약처 DB', sourceKey: 'dict',
    id: 'dict-strawberry-choco-cream',
    name: '투썸플레이스 스트로베리초콜릿생크림 케이크',
    brand: '투썸플레이스', category: '케이크 / 디저트',
    servingBasis: '100g', basisValue: 100, basisUnit: 'g',
    per100: { kcal: 215, carb: null, protein: 3.58, fat: null, sugar: 15.29, sodium: 65 },
    totalWeight: '726g', totalValue: 726, totalUnit: 'g',
    servingSize: '1조각(1/6, 약 121g) 260 kcal', servingValue: 121, servingUnit: 'g',
    note: '식약처 식품영양성분DB(투썸플레이스): 100g당 215 kcal · 단백질 3.58g · 당류 15.29g · 나트륨 65mg · 1판 726g(1,560 kcal). 1조각(1/6, 약 121g) ≈ 260 kcal.'
  }
};
function compactFoodQuery(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }
// 검색어 정규화 — { query(검색에 쓸 정식명), original, alias(맞은 줄임말), dictKey(내장 사전 키) }
function normalizeFoodQuery(q) {
  const raw = String(q == null ? '' : q).trim();
  const compact = compactFoodQuery(raw);
  if (compact) {
    for (let i = 0; i < FOOD_ALIAS_RULES.length; i++) {
      const rule = FOOD_ALIAS_RULES[i];
      for (let k = 0; k < rule.keys.length; k++) {
        const key = rule.keys[k];
        if (compact.indexOf(key) < 0) continue;
        const rest = compact.replace(key, '').replace(FOOD_ALIAS_FILLER_RE, '');
        if (rest) continue; // 줄임말 말고 다른 말이 남으면 다른 메뉴 이름 안의 우연 일치로 보고 건드리지 않는다
        return { query: rule.canonical, original: raw, alias: key, dictKey: rule.dictKey || '' };
      }
    }
  }
  return { query: raw, original: raw, alias: '', dictKey: '' };
}

async function fetchFoodJson(url, headers, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || FOOD_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'GET', headers: headers || {}, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { ok: res.ok, status: res.status, json: json };
  } finally {
    clearTimeout(timer);
  }
}

function foodApiKey(env) {
  const rawKey = String((env && env.DATA_GO_KR_API_KEY) || '').trim();
  return rawKey.split(/\s+/)[0] || ''; // 첫 토큰
}

// Cloudflare → apis.data.go.kr 은 연결 하나가 반영구적으로 hang 걸리는 경우가 있어(2026-12-30 실측)
// 같은 요청을 2개 병렬로 보내(hedged) 먼저 성공한 응답을 쓴다. 둘 다 실패하면 한 번 더 시도한다.
async function hedgeMfdsFetch(urlStr) {
  function runOne(ctrl) {
    const timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 6000);
    return fetch(urlStr, { method: 'GET', headers: { 'Accept': 'application/json' }, signal: ctrl.signal })
      .then(function (res) {
        return res.text().then(function (text) {
          let json = null;
          try { json = JSON.parse(text); } catch (e) { json = null; }
          if (!res.ok || !json) throw new Error('mfds_http_' + res.status);
          return json;
        });
      })
      .finally(function () { clearTimeout(timer); });
  }
  const ctrls = [new AbortController(), new AbortController()];
  try {
    const win = await Promise.any([runOne(ctrls[0]), runOne(ctrls[1])]);
    ctrls.forEach(function (c) { try { c.abort(); } catch (e) {} });
    return win;
  } catch (e) {
    throw new Error('mfds_http_0');
  }
}

async function searchMfdsFood(q, env) {
  const key = foodApiKey(env);
  if (!key) throw new Error('food_api_key_missing');
  const url = new URL(MFDS_ENDPOINT);
  url.searchParams.set('serviceKey', key);
  url.searchParams.set('pageNo', '1');
  url.searchParams.set('numOfRows', String(FOOD_PAGE_SIZE));
  url.searchParams.set('type', 'json');
  url.searchParams.set('FOOD_NM_KR', q);
  let json = null;
  let lastErr = '';
  // 1순위: TLS 소켓 직접 GET (Cloudflare fetch()의 간헐적 hang 우회 · 실측 8/8 성공 ~2.7s)
  try {
    json = await socketHttpsGetJson('apis.data.go.kr', url.pathname + url.search, 6500);
  } catch (e) {
    const se = String((e && e.message) || 'mfds_socket_err').slice(0, 40);
    lastErr = se;
    // 2순위: Workers fetch() hedged 요청
    try {
      json = await hedgeMfdsFetch(url.toString());
    } catch (e2) {
      lastErr = se + '+' + String((e2 && e2.message) || 'mfds_http_0').slice(0, 40);
    }
  }
  if (!json) throw new Error(lastErr || 'mfds_http_0');
  const r = { ok: true, status: 200, json: json };
  const head = r.json.header || {};
  const code = String(head.resultCode == null ? '' : head.resultCode);
  if (code && code !== '00' && code !== '0') throw new Error('mfds_result_' + code);
  const itemsRaw = r.json.body && r.json.body.items;
  let list = [];
  if (Array.isArray(itemsRaw)) list = itemsRaw;
  else if (itemsRaw && Array.isArray(itemsRaw.item)) list = itemsRaw.item;
  else if (itemsRaw && typeof itemsRaw === 'object' && itemsRaw.FOOD_NM_KR) list = [itemsRaw];
  const norm = list.map(normKrFood).filter(Boolean);
  return rankKrFoods(norm, q);
}

async function searchOffFood(q) {
  const url = new URL(OFF_ENDPOINT);
  url.searchParams.set('search_terms', q);
  url.searchParams.set('search_simple', '1');
  url.searchParams.set('action', 'process');
  url.searchParams.set('json', '1');
  url.searchParams.set('page_size', '8');
  // Open Food Facts는 간헐적으로 503을 돌려준다 — 최대 3번, 잠시 쉬였다 다시 시도한다
  let r = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(function (resolve) { setTimeout(resolve, 600 * attempt); });
    r = await fetchFoodJson(url.toString(), { 'Accept': 'application/json', 'User-Agent': FOOD_USER_AGENT }, 8000);
    if (r.ok && r.json) break;
  }
  if (!r.ok || !r.json) throw new Error('off_http_' + r.status);
  const products = Array.isArray(r.json.products) ? r.json.products : [];
  const seen = {};
  const out = [];
  for (let i = 0; i < products.length && out.length < FOOD_MAX_ITEMS; i++) {
    const it = normOffFood(products[i]);
    if (!it) continue;
    const pk = [it.name.toLowerCase(), it.brand.toLowerCase(), it.per100.kcal].join('|');
    if (seen[pk]) continue;
    seen[pk] = true;
    out.push(it);
  }
  return out;
}

async function foodSearch(query, scope, env) {
  const q = String(query == null ? '' : query).trim().slice(0, 60);
  if (!q) return { ok: false, error: 'missing_query', message: 'q(검색어)가 필요해요' };
  const sc = (scope === 'kr' || scope === 'global') ? scope : 'auto';
  const cacheKey = sc + '\n' + q.toLowerCase();
  const cached = foodCache.get(cacheKey);
  if (cached && (Date.now() - cached.at) < FOOD_CACHE_TTL_MS) return cached.payload;

  // 줄임말·오타 정규화 (2027-01-01) — 예: 스초샹 → 스트로베리초콜릿생크림, 아아 → 아이스아메리카노
  const alias = normalizeFoodQuery(q);
  const searchQ = alias.query;
  const dictItem = (alias.dictKey && FOOD_DICT[alias.dictKey]) ? FOOD_DICT[alias.dictKey] : null;
  function foodCachePut(p) {
    foodCache.set(cacheKey, { at: Date.now(), payload: p });
    if (foodCache.size > FOOD_CACHE_MAX) {
      const oldest = foodCache.keys().next().value;
      if (oldest != null) foodCache.delete(oldest);
    }
    return p;
  }
  function metaFields() {
    const m = {};
    if (alias.alias) { m.aliasMatched = alias.alias; m.normalizedQuery = searchQ; }
    return m;
  }
  // 내장 사전 항목(신상 메뉴) — 업스트림 식약처 DB에 아직 없으므로 조회 없이 즉시 반환
  if (dictItem && sc !== 'global') {
    return foodCachePut(Object.assign({
      ok: true, query: q, scope: sc, source: dictItem.source, sourceKey: 'dict',
      count: 1, items: [dictItem], tried: ['dict'], warnings: []
    }, metaFields()));
  }

  const korean = /[\uAC00-\uD7A3]/.test(searchQ);
  const order = sc === 'kr' ? ['kr'] : (sc === 'global' ? ['global'] : (korean ? ['kr', 'global'] : ['global', 'kr']));
  const tried = [];
  const warnings = [];
  let payload = null;
  for (let i = 0; i < order.length; i++) {
    const kind = order[i];
    tried.push(kind);
    let items = [];
    try {
      items = kind === 'kr' ? await searchMfdsFood(searchQ, env) : await searchOffFood(searchQ);
    } catch (e) {
      const code = String((e && e.message) || '').slice(0, 40);
      warnings.push((kind === 'kr' ? '식약처 DB 조회 실패' : 'Open Food Facts 조회 실패') + (code ? ' (' + code + ')' : ''));
      items = [];
    }
    if (items.length) {
      payload = Object.assign({
        ok: true, query: q, scope: sc, source: items[0].source, sourceKey: kind,
        count: items.length, items: items, tried: tried, warnings: warnings
      }, metaFields());
      break;
    }
    if (sc !== 'auto') break; // kr/global 지정이면 폴백하지 않는다
  }
  // 업스트림이 비었거나 실패해도 정규화된 사전 항목이 있으면 그 값으로 돌려준다(예: 식약처 DB 장애 시 스초생)
  if (!payload && dictItem) {
    payload = Object.assign({
      ok: true, query: q, scope: sc, source: dictItem.source, sourceKey: 'dict',
      count: 1, items: [dictItem], tried: tried, warnings: warnings
    }, metaFields());
  }
  if (!payload) {
    payload = Object.assign({ ok: true, query: q, scope: sc, source: '', sourceKey: '', count: 0, items: [], tried: tried, warnings: warnings }, metaFields());
  }
  if (!(payload.count === 0 && warnings.length)) { // 업스트림 오류로 빈 결과가 나온 경우는 캐시하지 않는다
    foodCachePut(payload);
  }
  return payload;
}

// ============================================================
// Gemini 호출 — 모델 폴백·헤지 (2026-12-30)
// ============================================================
// upstream 모델 1개 호출. 항상 { ok, status, text } 로 정규화한다(네트워크 오류는 status 0).
function geminiUpstream(model, raw, apiKey) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: raw
  }).then(function (res) {
    return res.text().then(function (text) {
      return { ok: res.ok, status: res.status, text: text, model: model };
    });
  }).catch(function () {
    return { ok: false, status: 0, text: '', model: model };
  });
}

// 다른 모델로 넘겨볼 만한 실패인가 — 서버 혼잡(503)·한도(429)·5xx·네트워크 오류만. 400/401/403은 요청 자체 문제라 그대로 돌려준다.
function geminiShouldFailover(status, text) {
  if (status === 0 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  return /UNAVAILABLE|high demand|overloaded|Service Unavailable|over capacity/i.test(String(text || '').slice(0, 400));
}

// 1순위·2순위 모델을 동시에 호출(병렬 레이스)해서 먼저 성공한 응답을 쓴다.
// 한쪽이 503·429·5xx·네트워크 오류면 다른 쪽을 기다리고, 둘 다 실패하면 1순위 응답을 그대로 돌려준다.
// 400·401·403 같은 요청 자체 오류는 재시도해도 같으므로 바로 그 응답을 돌려준다.
function geminiRaceCall(primary, alt, raw, apiKey) {
  return new Promise(function (resolve) {
    let done = false;
    let primaryRes = null;
    let altRes = null;
    function finish(r) {
      if (done || !r) return;
      done = true;
      resolve(r);
    }
    function settle() {
      if (done) return;
      if (primaryRes && primaryRes.ok) return finish(primaryRes);
      if (altRes && altRes.ok) return finish(altRes);
      if (primaryRes && !geminiShouldFailover(primaryRes.status, primaryRes.text)) return finish(primaryRes);
      if (altRes && !geminiShouldFailover(altRes.status, altRes.text)) return finish(altRes);
      if (primaryRes && altRes) return finish(primaryRes); // 둘 다 실패 → 1순위 오류를 그대로
    }
    geminiUpstream(primary, raw, apiKey).then(function (r) { primaryRes = r; settle(); });
    geminiUpstream(alt, raw, apiKey).then(function (r) { altRes = r; settle(); });
  });
}

// 예비 키 폴백 (2027-01-01): 1번 키(GEMINI_API_KEY)가 429·503·5xx·네트워크 오류이면
// env.GEMINI_API_KEY_2 로 같은 모델 레이스를 한 번 더 시도한다. 400·401·403 같은 요청 자체 오류는 재시도하지 않는다.
// 반환값의 keySlot 은 실제로 응답을 낸 키(1|2) — 키 값·문자열은 어디에도 넣지 않는다.
async function geminiCallWithFallback(primary, alt, raw, env) {
  const first = await geminiRaceCall(primary, alt, raw, env.GEMINI_API_KEY);
  first.keySlot = 1;
  if (first.ok) return first;
  const backupKey = env && env.GEMINI_API_KEY_2;
  if (!backupKey || !geminiShouldFailover(first.status, first.text)) return first;
  const second = await geminiRaceCall(primary, alt, raw, backupKey);
  if (second.ok) {
    second.keySlot = 2;
    return second;
  }
  return first; // 예비 키도 실패하면 1번 키의 오류 응답을 그대로 돌려준다
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    let reqUrl = null;
    try { reqUrl = new URL(request.url); } catch (e) { reqUrl = null; }

    // ---------- 식품영양 DB 조회: GET/POST /food-search (식약처 DB + Open Food Facts · 2026-12-30) ----------
    if (reqUrl && (reqUrl.pathname === '/food-search' || reqUrl.pathname === '/food-search/')) {
      if (origin && ALLOWED_ORIGINS.indexOf(origin) < 0) return jsonRes({ error: 'forbidden_origin' }, 403, cors);
      if (request.method !== 'GET' && request.method !== 'POST') return jsonRes({ error: 'method_not_allowed' }, 405, cors);
      let q = '', scope = 'auto';
      if (request.method === 'GET') {
        q = reqUrl.searchParams.get('q') || '';
        scope = reqUrl.searchParams.get('scope') || 'auto';
      } else {
        let body = null;
        try { body = await request.json(); } catch (e) { return jsonRes({ ok: false, error: 'bad_request' }, 400, cors); }
        q = (body && (body.q || body.query)) || '';
        scope = (body && body.scope) || 'auto';
      }
      const payload = await foodSearch(q, String(scope || 'auto').toLowerCase(), env);
      return jsonRes(payload, payload.error === 'missing_query' ? 400 : 200, Object.assign({}, cors, { 'Cache-Control': 'no-store' }));
    }

    // ---------- 사용량 조회: GET /usage 또는 GET /?usage=1 (횟수 통계만 · 키 없음) ----------
    if (request.method === 'GET') {
      const isUsage = !!reqUrl && (reqUrl.pathname === '/usage' || reqUrl.searchParams.get('usage') === '1');
      if (!isUsage) return jsonRes({ error: 'not_found' }, 404, cors);
      if (origin && ALLOWED_ORIGINS.indexOf(origin) < 0) return jsonRes({ error: 'forbidden_origin' }, 403, cors);
      const payload = await usagePayload(env);
      return jsonRes(payload, 200, Object.assign({}, cors, { 'Cache-Control': 'no-store' }));
    }

    if (request.method !== 'POST') return jsonRes({ error: 'method_not_allowed' }, 405, cors);
    if (origin && ALLOWED_ORIGINS.indexOf(origin) < 0) return jsonRes({ error: 'forbidden_origin' }, 403, cors);
    if (!env || !env.GEMINI_API_KEY) {
      return jsonRes({ error: 'server_not_configured', message: 'GEMINI_API_KEY secret이 설정되지 않았어요' }, 500, cors);
    }

    let payload;
    try { payload = await request.json(); } catch (e) { return jsonRes({ error: 'bad_request' }, 400, cors); }
    const user = String((payload && payload.user) || '').trim().slice(0, 40);
    if (!user) return jsonRes({ error: 'missing_user' }, 400, cors);
    // 화이트리스트 밖 모델(구버전 캐시 클라이언트의 gemini-2.5-flash 포함)은 1순위 모델로 보낸다
    const model = payload && ALLOWED_MODELS.indexOf(payload.model) >= 0 ? payload.model : GEMINI_PRIMARY_MODEL;
    const altModel = model === GEMINI_FALLBACK_MODEL ? GEMINI_PRIMARY_MODEL : GEMINI_FALLBACK_MODEL;
    const geminiBody = payload && payload.body;
    if (!geminiBody || typeof geminiBody !== 'object' || !Array.isArray(geminiBody.contents)) {
      return jsonRes({ error: 'bad_body', message: 'body.contents 배열이 필요해요' }, 400, cors);
    }
    const raw = JSON.stringify(geminiBody);
    if (raw.length > MAX_BODY_CHARS) return jsonRes({ error: 'payload_too_large' }, 413, cors);

    const date = kstDate(Date.now());
    const key = userKey(date, user);
    // 사용자별 카운터와 전체 합산 카운터를 병렬로 읽는다(직렬 await 2번 → 1번)
    const reads = await Promise.all([readCount(env, key), readTotal(env, date)]);
    const used = reads[0];
    if (used >= DAILY_LIMIT) {
      const h = Object.assign({}, cors, { 'X-AI-Limit': String(DAILY_LIMIT), 'X-AI-Remaining': '0' });
      return jsonRes({ error: 'daily_limit', message: '오늘 AI 횟수를 다 썼어요 (50/50)', remaining: 0 }, 429, h);
    }

    // 공용 키 전체 합산 예산(하루 500회) 확인
    const tkey = totalKey(date);
    const totalUsed = reads[1];
    if (totalUsed >= DAILY_BUDGET) {
      const h = Object.assign({}, cors, {
        'X-AI-Limit': String(DAILY_LIMIT),
        'X-AI-Remaining': String(Math.max(0, DAILY_LIMIT - used)),
        'X-AI-Total': String(totalUsed),
        'X-AI-Budget': String(DAILY_BUDGET)
      });
      return jsonRes({
        error: 'daily_budget',
        message: '오늘 공용 AI 사용량을 다 썼어요 (' + DAILY_BUDGET + '/' + DAILY_BUDGET + ')',
        total: totalUsed,
        dailyBudget: DAILY_BUDGET
      }, 429, h);
    }

    // 먼저 1회 예약(사용자별 + 전체 합산)을 병렬로 쓰기 시작하고, 그 사이에 Gemini를 호출한다.
    // 응답을 돌려주기 전에 예약 쓰기가 끝났는지 반드시 await 한다(한도 우회 방지).
    // Gemini가 실패하면 예약을 되돌린다(사용자별·전체 합산 모두).
    const reserve = Promise.all([writeCount(env, key, used + 1), writeCount(env, tkey, totalUsed + 1)]);
    const upstream = await geminiCallWithFallback(model, altModel, raw, env);
    await reserve;
    if (!upstream.ok) {
      await Promise.all([writeCount(env, key, used), writeCount(env, tkey, totalUsed)]);
    } else if (upstream.keySlot === 2) {
      // 예비 키로 성공한 요청만 오늘 카운터에 올린다(한도 계산은 1번 키와 같은 요청 1회 기준)
      try {
        const bkey = backupUsedKey(date);
        const bUsed = await readCount(env, bkey);
        await writeCount(env, bkey, bUsed + 1);
      } catch (e) { /* 카운터 기록 실패는 응답에 영향 없음 */ }
    }
    if (upstream.status === 0) {
      const h = Object.assign({}, cors, {
        'X-AI-Limit': String(DAILY_LIMIT),
        'X-AI-Remaining': String(Math.max(0, DAILY_LIMIT - used)),
        'X-AI-Total': String(totalUsed),
        'X-AI-Budget': String(DAILY_BUDGET)
      });
      return jsonRes({ error: 'upstream_network', message: 'Gemini 서버에 연결하지 못했어요' }, 502, h);
    }

    const remaining = Math.max(0, DAILY_LIMIT - (upstream.ok ? used + 1 : used));
    const totalNow = upstream.ok ? totalUsed + 1 : totalUsed;
    const text = upstream.text;
    const headers = Object.assign({}, cors, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-AI-Limit': String(DAILY_LIMIT),
      'X-AI-Remaining': String(remaining),
      'X-AI-Total': String(totalNow),
      'X-AI-Budget': String(DAILY_BUDGET),
      'X-AI-Model': String(upstream.model || model), // 실제로 응답한 모델(폴백·헤지 진단용 · 브라우저에는 노출 안 함)
      'X-AI-Key': String(upstream.keySlot || 1) // 실제로 응답한 키 슬롯 1|2 (진단용 · 브라우저 비노출. 키 값 아님)
    });
    return new Response(text, { status: upstream.status, headers });
  }
};
