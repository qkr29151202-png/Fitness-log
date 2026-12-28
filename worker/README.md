# 득근득근 Gemini Flash 프록시 — Cloudflare Workers (무료 플랜)

> **배포 상태 (2026-12-28):** `https://fitness-gemini-proxy.qkr29151202.workers.dev` · 계정 `510d9b25a5c45fedd54b4b751cc47f9d` · 시크릿 `GEMINI_API_KEY` 등록됨 · KV `RATE_KV` 바인딩됨(`wrangler.toml`) · 실호출 `POST "hi"` → HTTP 200 · `X-AI-Limit: 50` · `X-AI-Remaining` 확인 · `GET /usage` → HTTP 200. `index.html`의 `WORKER_URL`에 이 주소가 꽂혀 있다.

## 배포 3줄
1. `cd repos/fitness-log/worker && npx wrangler login && npx wrangler deploy`
2. `npx wrangler secret put GEMINI_API_KEY` → Google AI Studio에서 만든 Gemini API 키를 붙여넣기
3. 배포 출력의 `https://fitness-gemini-proxy.<서브도메인>.workers.dev` 주소를 `index.html`의 `WORKER_URL` 상수에 꽂고 커밋 (`main`·`gh-pages` 푸시)

## 동작
- `POST /` 요청 본문 `{ "user": "도협", "model": "gemini-3.5-flash-lite", "body": <Gemini generateContent JSON> }`
  → Google `v1beta/models/{model}:generateContent`로 중계하고 응답 본문을 그대로 돌려준다.
- `GET /usage` (또는 `GET /?usage=1`) → `{ date, total, dailyBudget: 500, byUser: { "도협": 3, … } }` JSON · `Cache-Control: no-store` · CORS 허용. **횟수 통계만 반환하고 키·시크릿·요청 본문은 절대 넣지 않는다.** `date`·`total`은 한국시간(KST) 날짜 기준.
- CORS: `https://qkr29151202-png.github.io`만 허용 · `X-AI-Limit`(50) · `X-AI-Remaining` · `X-AI-Total` · `X-AI-Budget`(500) 헤더 노출.
- 모델 화이트리스트 `gemini-3.5-flash-lite`(기본) · `gemini-2.5-flash`(구버전 호환) · 본문 4.5MB 상한 · 사용자(`user`)별 하루 50회 제한(날짜는 한국시간 KST) · **전체 합산 하루 500회(`DAILY_BUDGET`) 예산**(넘으면 `429 daily_budget`).
- 한도 카운터: `RATE_KV` 바인딩이 있으면 KV(2일 TTL), 없으면 워커 인스턴스 메모리(콜드 스타트 시 초기화될 수 있음). 키는 사용자별 `ai:<날짜>:<user>`, 전체 합산 `total:<날짜>`. `total` 키가 없는 날은 첫 조회 시 사용자별 합계로 씨앗을 심는다.
- 실패한 호출(Gemini 4xx/5xx·네트워크 오류)은 사용자별·전체 합산 횟수 모두에 넣지 않는다(예약 후 되돌림).
- 키는 `env.GEMINI_API_KEY` 시크릿으로만 읽는다 — 저장소·브라우저·Firestore에 남지 않는다.

## 앱 쪽 사용 (관리자 전용 게이지)
- `index.html`은 **도협(관리자) 본인 공간의 요약 탭에만** `공용 AI 사용량 · 오늘 N / 500회` 1줄 게이지를 렌더한다(성학 등 다른 사용자·타인 열람 모드·단일 모드에서는 DOM 없음).
- 앱 진입·요약 탭 열람 때와 AI 호출 직후 `GET /usage`를 비동기 조회해 수치를 갱신한다(실패 시 조용히 `—`, 화면 블로킹 없음).

## KV로 한도 유지 (적용됨)
`RATE_KV` 네임스페이스(`3c4c2a9811d34205a7abae4498a4067f`)가 `wrangler.toml`의 `[[kv_namespaces]]`에 바인딩되어 있어 워커 인스턴스가 바뀌어도 사용자별 하루 50회 카운터(`ai:<KST 날짜>:<user>`)와 전체 합산 하루 500회 카운터(`total:<KST 날짜>`)가 유지된다. 없으면 메모리 폴백으로 동작한다.
(무료 플랜 KV는 하루 쓰기 1,000회 제한 — 개인·소수 사용 기준으로 충분)

## 앱 쪽 설정
- 워커 없이도 `index.html` → `AI 기록` → `AI 설정`에서 **내 Gemini API 키**를 넣으면 바로 동작한다(BYOK · `localStorage`에만 저장).
- 우선순위: 내 키(BYOK) → 워커 프록시. `WORKER_URL`이 비어 있으면 BYOK만 쓴다.
