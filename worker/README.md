# 득근득근 Gemini Flash 프록시 — Cloudflare Workers (무료 플랜)

> **배포 상태 (2026-12-28):** `https://fitness-gemini-proxy.qkr29151202.workers.dev` · 계정 `510d9b25a5c45fedd54b4b751cc47f9d` · 시크릿 `GEMINI_API_KEY` 등록됨 · KV `RATE_KV` 바인딩됨(`wrangler.toml`) · 실호출 `POST "hi"` → HTTP 200 · `X-AI-Limit: 50` · `X-AI-Remaining: 49` 확인. `index.html`의 `WORKER_URL`에 이 주소가 꽂혀 있다.

## 배포 3줄
1. `cd repos/fitness-log/worker && npx wrangler login && npx wrangler deploy`
2. `npx wrangler secret put GEMINI_API_KEY` → Google AI Studio에서 만든 Gemini API 키를 붙여넣기
3. 배포 출력의 `https://fitness-gemini-proxy.<서브도메인>.workers.dev` 주소를 `index.html`의 `WORKER_URL` 상수에 꽂고 커밋 (`main`·`gh-pages` 푸시)

## 동작
- `POST /` 요청 본문 `{ "user": "도협", "model": "gemini-3.5-flash-lite", "body": <Gemini generateContent JSON> }`
  → Google `v1beta/models/{model}:generateContent`로 중계하고 응답 본문을 그대로 돌려준다.
- CORS: `https://qkr29151202-png.github.io`만 허용 · `X-AI-Limit`(50) · `X-AI-Remaining` 헤더 노출.
- 모델 화이트리스트 `gemini-3.5-flash-lite`(기본) · `gemini-2.5-flash`(구버전 호환) · 본문 4.5MB 상한 · 사용자(`user`)별 하루 50회 제한(날짜는 한국시간 KST).
- 한도 카운터: `RATE_KV` 바인딩이 있으면 KV(2일 TTL), 없으면 워커 인스턴스 메모리(콜드 스타트 시 초기화될 수 있음).
- 실패한 호출(Gemini 4xx/5xx·네트워크 오류)은 횟수에 넣지 않는다.
- 키는 `env.GEMINI_API_KEY` 시크릿으로만 읽는다 — 저장소·브라우저·Firestore에 남지 않는다.

## KV로 한도 유지 (적용됨)
`RATE_KV` 네임스페이스(`3c4c2a9811d34205a7abae4498a4067f`)가 `wrangler.toml`의 `[[kv_namespaces]]`에 바인딩되어 있어 워커 인스턴스가 바뀌어도 사용자별 하루 50회 카운터(`ai:<KST 날짜>:<user>`, 2일 TTL)가 유지된다. 없으면 메모리 폴백으로 동작한다.
(무료 플랜 KV는 하루 쓰기 1,000회 제한 — 개인·소수 사용 기준으로 충분)

## 앱 쪽 설정
- 워커 없이도 `index.html` → `AI 기록` → `AI 설정`에서 **내 Gemini API 키**를 넣으면 바로 동작한다(BYOK · `localStorage`에만 저장).
- 우선순위: 내 키(BYOK) → 워커 프록시. `WORKER_URL`이 비어 있으면 BYOK만 쓴다.
