# 득근득근 Gemini Flash 프록시 — Cloudflare Workers (무료 플랜)

> **배포 상태 (2026-12-30):** `https://fitness-gemini-proxy.qkr29151202.workers.dev` · 계정 `510d9b25a5c45fedd54b4b751cc47f9d` · 시크릿 `GEMINI_API_KEY`·`GEMINI_API_KEY_2`·`DATA_GO_KR_API_KEY` 등록됨 · KV `RATE_KV` 바인딩됨(`wrangler.toml`) · `/food-search` 신설(식약처 식품영양성분DB + Open Food Facts) · 실호출 `POST "hi"` → HTTP 200 · `GET /usage` → HTTP 200. `index.html`의 `WORKER_URL`에 이 주소가 꽂혀 있다.

## 2027-01-01 추가 — 예비 키 폴백 · 줄임말/신상 사전
- **예비 키 폴백 (`GEMINI_API_KEY_2`)**: `POST /`(Gemini 호출)는 1차로 `env.GEMINI_API_KEY`로 모델 레이스를 돌리고, 결과가 429(한도 초과)·503/5xx·네트워크 오류(`geminiShouldFailover`)면 `env.GEMINI_API_KEY_2`로 같은 레이스를 한 번 더 시도한다(`geminiCallWithFallback`). 400·401·403 같은 요청 자체 오류는 재시도하지 않는다. 1번 키가 성공하면 예비 키는 부르지 않는다. 예비 키로 성공한 요청 수는 KV `backup:{KST 날짜}`에 오늘 합계로 쌓이고, 응답 헤더 `X-AI-Key`(1|2 · 진단용 · CORS 비노출 · 키 값 아님)로 실제 응답 키를 알려준다. `GET /usage`에 `backupKeyConfigured: true/false`와 `backupUsedToday`(0이면 1번 키만 사용)가 추가되고, 일일 한도(사용자 50회 · 전체 500회) 계산은 키와 무관하게 요청 1건당 1회 그대로다.
- **줄임말·오타·신상 메뉴 사전**: `/food-search`는 검색 전에 `normalizeFoodQuery`로 줄임말·오타를 정식 메뉴명으로 바꿔 식약처 DB에 조회한다(브랜드·수량·조각 같은 꾸밈말이 남는 검색어에만 적용 — `더블빅맥`·`기네스와퍼`·`스초생사각케이크`는 건드리지 않는다).
  - `크초생`/`크림탑스초생`/`크초샹` → **`투썸플레이스 크림탑 스초생`** — 식약처 DB에 없어 브랜드 공식 수치를 내장(`FOOD_DICT.creamtop`, 출처 `브랜드 공식`): 1판 919g `2,385 kcal`·단 34g·당 132g·포화지방 101g·나트륨 650mg(총 탄수화물·총 지방은 공식 미공개), 100g당 259.5 kcal, 1/8조각(약 115g) 298 kcal. 업스트림 조회 없이 즉시 반환.
  - `스초생`/`스초샹`/`스초센` → **`스트로베리초콜릿생크림`**(투썸 스트로베리초콜릿생크림 케이크 — 식약처 DB 100g당 215 kcal·단 3.58g·당 15.29g·나트륨 65mg·1판 726g·1,560 kcal). 식약처 DB에 바로 없는 상황을 대비해 같은 값의 사전 항목(`FOOD_DICT.strawberry`, 출처 `식약처 DB`)을 내장한다.
  - 그 외: `아아`→아이스아메리카노 · `뜨아`→아메리카노 · `디카아아`→디카페인아메리카노 · `바라`/`아바라`→바닐라라떼 · `자허블`→자몽허니블랙티 · `아샷추`→아샷추 · `불싸이`→불싸이버거 · `싸이버거`→싸이버거 · `빅맥`→빅맥 · `와퍼`→와퍼 · `더단백`→더단백 · `떠먹는 스초생`→떠먹는스트로베리초콜릿생크림 · `파티팩 스초생`→파티팩스트로베리초콜릿생크림.
  - 응답에는 `aliasMatched`(맞은 줄임말)와 `normalizedQuery`(정식 검색어)가 함께 오고, 사전 항목에는 `note`(공식 표기·1조각 환산)가 붙는다.
- **웹 검색(Gemini Google Search Grounding) 크로스체크 보류**: 무료 티어 키(1·2번 모두)에서 `tools:[{google_search:{}}]` 는 `gemini-3.5-flash-lite`·`gemini-3.1-flash-lite`·`gemini-3-flash-preview`·`gemini-3.5-flash` 등 전 모델이 즉시 `429 RESOURCE_EXHAUSTED`(검색 grounding 할당량 0)로 막혔다(Interactions API 포함, 2027-01-01 실측). Google 공식 문서·포럼도 Grounding with Google Search 는 무료 티어 미제공(유료 결제 필요)이라고 명시한다. 그래서 깨진 호출은 넣지 않고, 그 자리를 줄임말·신상 사전으로 대신한다. 유료 티어로 바뀌면 `/food-search`의 사전 미스 경로에 grounding 호출을 붙이는 작은 패치로 켤 수 있다.

## 배포 3줄
1. `cd repos/fitness-log/worker && npx wrangler login && npx wrangler deploy`
2. `npx wrangler secret put GEMINI_API_KEY` → Google AI Studio에서 만든 Gemini API 키를 붙여넣기
3. 배포 출력의 `https://fitness-gemini-proxy.<서브도메인>.workers.dev` 주소를 `index.html`의 `WORKER_URL` 상수에 꽂고 커밋 (`main`·`gh-pages` 푸시)

## 동작
- `POST /` 요청 본문 `{ "user": "도협", "model": "gemini-3.5-flash-lite", "body": <Gemini generateContent JSON> }`
  → **모델 병렬 레이스(2026-12-30)**: `payload.body`를 `gemini-3.5-flash-lite`(1순위)와 `gemini-3.1-flash-lite`(2순위)에 **동시에** 보내 먼저 성공한 응답을 돌려준다(`geminiRaceCall()`). 한쪽이 503·429·5xx·네트워크 오류이면 다른 쪽을 기다리고, 둘 다 실패하면 1순위 오류를 그대로 돌려준다. 400·401·403은 재시도해도 같으므로 바로 그 응답을 돌려준다. 실제로 응답한 모델은 `X-AI-Model` 헤더(진단용 · 브라우저 비노출)로 확인한다. 화이트리스트 밖 모델(구 `gemini-2.5-flash` 포함)은 1순위로 보낸다.
  → Google `v1beta/models/{model}:generateContent`로 중계하고 응답 본문을 그대로 돌려준다.
- `GET /usage` (또는 `GET /?usage=1`) → `{ date, total, dailyBudget: 500, byUser: { "도협": 3, … } }` JSON · `Cache-Control: no-store` · CORS 허용. **횟수 통계만 반환하고 키·시크릿·요청 본문은 절대 넣지 않는다.** `date`·`total`은 한국시간(KST) 날짜 기준.
- CORS: `https://qkr29151202-png.github.io`만 허용 · `X-AI-Limit`(50) · `X-AI-Remaining` · `X-AI-Total` · `X-AI-Budget`(500) 헤더 노출.
- 모델 화이트리스트 `gemini-3.5-flash-lite`(1순위) · `gemini-3.1-flash-lite`(2순위 · 무료 한도 각 500회/일·15 RPM) · 본문 4.5MB 상한 · 사용자(`user`)별 하루 50회 제한(날짜는 한국시간 KST) · **전체 합산 하루 500회(`DAILY_BUDGET`) 예산**(넘으면 `429 daily_budget`). 한 요청이 두 모델로 나가므로 실제 업스트림 호출은 최대 사용자 예산의 2배다.
- **KV 병렬화(2026-12-30)**: 사용자별·전체 합산 카운터 읽기(`Promise.all([readCount, readTotal])`)와 예약 쓰기(`Promise.all([writeCount(user), writeCount(total)])`)를 병렬로 처리한다. 예약 쓰기는 Gemini 호출과 겹쳐 돌리고 응답 전에 반드시 `await`한다(한도 우회 없음). 실패 시 두 카운터를 함께 되돌린다.
- **Smart Placement 제거(2026-12-30 실측)**: `[placement] mode = "smart"`를 켜도 이 환경에서는 `cf-placement: local-PDX`(로컬 실행)였고 `/food-search`(약 3.1~3.3초)·Gemini 호출 시간이 켜기 전후 차이가 없어, 사용자 가까운 콜로에서 바로 실행되도록 `wrangler.toml`에서 뺐다(식약처 `/food-search` 신라면 실조회 정상 확인).
- 한도 카운터: `RATE_KV` 바인딩이 있으면 KV(2일 TTL), 없으면 워커 인스턴스 메모리(콜드 스타트 시 초기화될 수 있음). 키는 사용자별 `ai:<날짜>:<user>`, 전체 합산 `total:<날짜>`. `total` 키가 없는 날은 첫 조회 시 사용자별 합계로 씨앗을 심는다.
- 실패한 호출(Gemini 4xx/5xx·네트워크 오류)은 사용자별·전체 합산 횟수 모두에 넣지 않는다(예약 후 되돌림).
- 키는 `env.GEMINI_API_KEY` 시크릿으로만 읽는다 — 저장소·브라우저·Firestore에 남지 않는다.

## 식품영양 DB 조회 — `GET/POST /food-search` (2026-12-30 신설)
- 요청: `GET /food-search?q=<검색어>&scope=<auto|kr|global>` (또는 `POST /food-search` 본문 `{ "q", "scope" }`). CORS는 기존 `ALLOWED_ORIGINS` 그대로.
- 응답: `{ ok, query, scope, source, sourceKey, count, items[, tried, warnings] }` · `Cache-Control: no-store` · 워커 메모리 10분 캐시(업스트림 오류로 빈 결과가 난 경우는 캐시하지 않음).
- 정규화 항목: `{ source: '식약처 DB' | 'Open Food Facts', sourceKey, id, name, brand, category, servingBasis, basisValue, basisUnit, per100: { kcal, carb, protein, fat, sugar, sodium }, totalWeight, totalValue, totalUnit, servingSize, servingValue, servingUnit }` — 모든 수치는 100g(100mL)당 기준.
- **국내(식약처 DB)**: `https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03` · `serviceKey=env.DATA_GO_KR_API_KEY` 첫 토큰 · `pageNo=1&numOfRows=10&type=json&FOOD_NM_KR=<검색어>`.
  - 매핑: `AMT_NUM1` 열량 kcal · `AMT_NUM3` 단백질 g · `AMT_NUM4` 지방 g · `AMT_NUM6` 탄수화물 g · `AMT_NUM7` 당류 g · `AMT_NUM13` 나트륨 mg · `SERVING_SIZE` 기준량(예 `100g`) · `Z10500` 총중량(예 `120.000g`) · `NUTRI_AMOUNT_SERVING` 1회 섭취참고량 · `MAKER_NM` 제조사 · `FOOD_CD` 코드. `"2,117.000"` 같은 콤마는 제거해 숫자로 파싱. 기준량이 100g/100mL가 아니면 100당으로 환산.
  - 정렬: 정확 일치 > 접두 > 포함, 상용제품 가점, 짧은 이름 우선, 이름·제조사·kcal·총중량 중복 제거 후 최대 8건.
  - **Cloudflare → apis.data.go.kr 연결 이슈(실측)**: Workers `fetch()`가 간헐적으로 타임아웃/522를 돌려줘서 TLS 소켓(`cloudflare:sockets` `connect(..., { secureTransport: 'starttls' })` + `startTls`)으로 HTTP/1.1 GET을 보내는 경로를 1순위로 쓰고, 실패하면 기존 `fetch()` hedged 요청(병렬 2개)을 2순위로 쓴다. 응답은 `Transfer-Encoding: chunked`라 바이트 단위로 조립한다.
- **해외(Open Food Facts)**: `https://world.openfoodfacts.org/cgi/search.pl?search_terms=<검색어>&search_simple=1&action=process&json=1&page_size=8` · User-Agent `FitnessLogNutritionLookup/1.0` · `product_name`·`brands`·`serving_size`·`quantity`·`nutriments`의 `energy-kcal_100g`/`carbohydrates_100g`/`proteins_100g`/`fat_100g`/`sugars_100g`/`sodium_100g`(g→mg) 사용, `energy-kcal_100g`가 없으면 `energy_100g(kJ)/4.184`. 간헐적 503은 한 번 재시도.
- **scope 동작**: `kr`=식약처만 · `global`=Open Food Facts만 · `auto`(기본)=한글이면 식약처 → 0건이면 Open Food Facts, 영문이면 Open Food Facts → 0건이면 식약처.
- 시크릿 `DATA_GO_KR_API_KEY`는 `npx wrangler secret put DATA_GO_KR_API_KEY`로 등록(저장소·응답·로그에 값이 남지 않는다).
- 앱 쪽: `index.html`이 1차 Gemini 호출이 `meal` 응답에 `dbQuery`를 달면 `/food-search`를 호출하고, 그 실제 수치를 2차 Gemini 컨텍스트로 넣어 섭취량에 맞게 환산한 뒤 카드 항목에 `식약처 DB` / `Open Food Facts` 배지를 표시한다.

## 앱 쪽 사용 (관리자 전용 게이지)
- `index.html`은 **도협(관리자) 본인 공간의 요약 탭에만** `공용 AI 사용량 · 오늘 N / 500회` 1줄 게이지를 렌더한다(성학 등 다른 사용자·타인 열람 모드·단일 모드에서는 DOM 없음).
- 앱 진입·요약 탭 열람 때와 AI 호출 직후 `GET /usage`를 비동기 조회해 수치를 갱신한다(실패 시 조용히 `—`, 화면 블로킹 없음).

## KV로 한도 유지 (적용됨)
`RATE_KV` 네임스페이스(`3c4c2a9811d34205a7abae4498a4067f`)가 `wrangler.toml`의 `[[kv_namespaces]]`에 바인딩되어 있어 워커 인스턴스가 바뀌어도 사용자별 하루 50회 카운터(`ai:<KST 날짜>:<user>`)와 전체 합산 하루 500회 카운터(`total:<KST 날짜>`)가 유지된다. 없으면 메모리 폴백으로 동작한다.
(무료 플랜 KV는 하루 쓰기 1,000회 제한 — 개인·소수 사용 기준으로 충분)

## 앱 쪽 설정
- 워커 없이도 `index.html` → `AI 기록` → `AI 설정`에서 **내 Gemini API 키**를 넣으면 바로 동작한다(BYOK · `localStorage`에만 저장).
- 우선순위: 내 키(BYOK) → 워커 프록시. `WORKER_URL`이 비어 있으면 BYOK만 쓴다.
