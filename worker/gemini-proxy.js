/**
 * 득근득근 — Gemini Flash 프록시 (Cloudflare Workers · 무료 플랜)
 * ------------------------------------------------------------------
 * 브라우저(index.html)에는 API 키를 절대 넣지 않는다. 이 워커가 env.GEMINI_API_KEY 시크릿으로
 * Google Gemini generateContent를 중계하고, 사용자(user)별 하루 20회 한도를 강제한다.
 *
 * 요청  : POST /  { "user": "도협", "model": "gemini-3.5-flash-lite", "body": <Gemini generateContent JSON> }
 * 응답  : Google 응답 본문 그대로 + 헤더 X-AI-Limit / X-AI-Remaining
 * CORS  : https://qkr29151202-png.github.io 만 허용
 * 한도  : RATE_KV 바인딩(있으면) · 없으면 워커 인스턴스 메모리 (날짜는 한국시간 KST)
 */

const ALLOWED_ORIGINS = ['https://qkr29151202-png.github.io'];
const DAILY_LIMIT = 20;
// 기본은 첫 항목(gemini-3.5-flash-lite). 구버전 캐시 클라이언트가 보내는 gemini-2.5-flash도 계속 허용
const ALLOWED_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_BODY_CHARS = 4500000; // 사진 1장(768px JPEG ≈ 100~300KB base64) + 텍스트 여유

// KV(RATE_KV)가 없을 때 쓰는 인스턴스 메모리 카운터 — 콜드 스타트 때 초기화될 수 있다
const memoryCounts = new Map();

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.indexOf(origin) >= 0 ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-AI-Remaining, X-AI-Limit',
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
      await env.RATE_KV.put(key, val, { expirationTtl: 172800 }); // 2일 뒤 자동 만료
      return;
    } catch (e) { /* KV 오류 → 메모리에도 기록 */ }
  }
  memoryCounts.set(key, Number(val));
  if (memoryCounts.size > 2000) {
    const keys = Array.from(memoryCounts.keys());
    for (const k of keys.slice(0, keys.length - 1000)) memoryCounts.delete(k);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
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

    const key = 'ai:' + kstDate(Date.now()) + ':' + user;
    const used = await readCount(env, key);
    if (used >= DAILY_LIMIT) {
      const h = Object.assign({}, cors, { 'X-AI-Limit': String(DAILY_LIMIT), 'X-AI-Remaining': '0' });
      return jsonRes({ error: 'daily_limit', message: '오늘 AI 횟수를 다 썼어요 (20/20)', remaining: 0 }, 429, h);
    }

    // 먼저 1회 예약하고 → Gemini가 실패(429 한도 초과 포함)하면 되돌린다
    await writeCount(env, key, used + 1);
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
      const h = Object.assign({}, cors, { 'X-AI-Limit': String(DAILY_LIMIT), 'X-AI-Remaining': String(Math.max(0, DAILY_LIMIT - used)) });
      return jsonRes({ error: 'upstream_network', message: 'Gemini 서버에 연결하지 못했어요' }, 502, h);
    }
    if (!upstream.ok) await writeCount(env, key, used);

    const remaining = Math.max(0, DAILY_LIMIT - (upstream.ok ? used + 1 : used));
    const text = await upstream.text();
    const headers = Object.assign({}, cors, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-AI-Limit': String(DAILY_LIMIT),
      'X-AI-Remaining': String(remaining)
    });
    return new Response(text, { status: upstream.status, headers });
  }
};
