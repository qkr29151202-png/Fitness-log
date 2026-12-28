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
 */

const ALLOWED_ORIGINS = ['https://qkr29151202-png.github.io'];
const DAILY_LIMIT = 50;
const DAILY_BUDGET = 500; // 공용 API 키 전체 합산 하루 상한 — 관리자(도협) 홈 화면 게이지 기준
// 기본은 첫 항목(gemini-3.5-flash-lite). 구버전 캐시 클라이언트가 보내는 gemini-2.5-flash도 계속 허용
const ALLOWED_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_BODY_CHARS = 4500000; // 사진 1장(768px JPEG ≈ 100~300KB base64) + 텍스트 여유
const KV_TTL = 172800; // 2일 뒤 자동 만료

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
  return { date: date, total: total, dailyBudget: DAILY_BUDGET, byUser: byUser };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // ---------- 사용량 조회: GET /usage 또는 GET /?usage=1 (횟수 통계만 · 키 없음) ----------
    if (request.method === 'GET') {
      let url = null;
      try { url = new URL(request.url); } catch (e) { url = null; }
      const isUsage = !!url && (url.pathname === '/usage' || url.searchParams.get('usage') === '1');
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
    const model = payload && ALLOWED_MODELS.indexOf(payload.model) >= 0 ? payload.model : ALLOWED_MODELS[0];
    const geminiBody = payload && payload.body;
    if (!geminiBody || typeof geminiBody !== 'object' || !Array.isArray(geminiBody.contents)) {
      return jsonRes({ error: 'bad_body', message: 'body.contents 배열이 필요해요' }, 400, cors);
    }
    const raw = JSON.stringify(geminiBody);
    if (raw.length > MAX_BODY_CHARS) return jsonRes({ error: 'payload_too_large' }, 413, cors);

    const date = kstDate(Date.now());
    const key = userKey(date, user);
    const used = await readCount(env, key);
    if (used >= DAILY_LIMIT) {
      const h = Object.assign({}, cors, { 'X-AI-Limit': String(DAILY_LIMIT), 'X-AI-Remaining': '0' });
      return jsonRes({ error: 'daily_limit', message: '오늘 AI 횟수를 다 썼어요 (50/50)', remaining: 0 }, 429, h);
    }

    // 공용 키 전체 합산 예산(하루 500회) 확인
    const tkey = totalKey(date);
    const totalUsed = await readTotal(env, date);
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

    // 먼저 1회 예약(사용자별 + 전체 합산)하고 → Gemini가 실패(429 한도 초과 포함)하면 되돌린다
    await writeCount(env, key, used + 1);
    await writeCount(env, tkey, totalUsed + 1);
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    let upstream;
    try {
      upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: raw
      });
    } catch (e) {
      await writeCount(env, key, used);
      await writeCount(env, tkey, totalUsed);
      const h = Object.assign({}, cors, {
        'X-AI-Limit': String(DAILY_LIMIT),
        'X-AI-Remaining': String(Math.max(0, DAILY_LIMIT - used)),
        'X-AI-Total': String(totalUsed),
        'X-AI-Budget': String(DAILY_BUDGET)
      });
      return jsonRes({ error: 'upstream_network', message: 'Gemini 서버에 연결하지 못했어요' }, 502, h);
    }
    if (!upstream.ok) {
      await writeCount(env, key, used);
      await writeCount(env, tkey, totalUsed);
    }

    const remaining = Math.max(0, DAILY_LIMIT - (upstream.ok ? used + 1 : used));
    const totalNow = upstream.ok ? totalUsed + 1 : totalUsed;
    const text = await upstream.text();
    const headers = Object.assign({}, cors, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-AI-Limit': String(DAILY_LIMIT),
      'X-AI-Remaining': String(remaining),
      'X-AI-Total': String(totalNow),
      'X-AI-Budget': String(DAILY_BUDGET)
    });
    return new Response(text, { status: upstream.status, headers });
  }
};
