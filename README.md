# 득근득근 (Fitness-log)

운동·식단 기록 웹앱. 정적 HTML 한 페이지(`index.html`)를 GitHub Pages로 배포하고, 기록은 **Firebase Firestore**의 사용자별 문서(`fitness_users/{닉네임}`)에 저장하는 멀티유저 앱이다. 아이폰 홈 화면에 두고 쓰는 모바일 앱 형태로 최적화되어 있다.

- **앱**: https://qkr29151202-png.github.io/Fitness-log/
- **내 공간**: https://qkr29151202-png.github.io/Fitness-log/?user={닉네임}
- **AI·자동화용 규격서**: [AI_GUIDE.md](AI_GUIDE.md)
- **범용 입력 스크립트**: [scripts/fitness_quick.py](scripts/fitness_quick.py)

---

## 사용법 (사람)

1. `?user={닉네임}` 주소로 들어간다. 처음이면 **내 기록 시작하기**에서 닉네임과 4자리 PIN을 정해 공간을 만든다.
2. 들어가면 **🔒 PIN 잠금 화면**이 먼저 뜨고, PIN을 풀기 전에는 이름 외 개인 데이터가 화면에 그려지지 않는다. 잠금 화면 아래 `다른 기록 열기 / 새로 시작` 링크로 다른 공간을 열거나 새로 시작할 수 있다.
3. 해당 공간의 4자리 PIN을 한 번 맞히면 그 기기(`localStorage`)에 영구 저장되고, 그때부터는 별도 열람 모드 없이 **바로 편집 모드**로 열린다(식단 수정·삭제, 운동·대표운동 PR·인바디 추가·수정, 루틴 위저드 세트 입력·저장). 로그아웃(`내 공간 잠그기` / `다른 사용자로 전환`) 전까지 유지된다. `?user=` 없는 기본 주소로 들어오면 마지막으로 로그인한 사용자를 이어서 연다.
4. 상단 우측 `[닉네임]` 배지(내 공간 메뉴)에서 공유 주소 복사, 목표 설정, 테마 전환, 내 공간 잠그기, 다른 사용자로 전환을 할 수 있다.
5. 관리자(도협)가 PIN으로 본인 인증한 세션에서 계정 메뉴의 `전체 사용자 보기`로 다른 사용자를 선택하면, 그 사용자의 PIN 없이 **읽기 전용**으로 열람한다. 상단에 `👁️ 열람 중 · 도협` 배지와 `내 공간으로 돌아가기` 버튼이 뜨고, 수정·저장 버튼과 입력칸은 모두 잠긴다. 사용자 목록은 Firestore REST 컬렉션 GET(8초 타임아웃)을 먼저 쓰고 실패할 때만 SDK 목록 조회(3초 타임아웃)로 폴백하며, 10초 안에 결과가 없으면 오류와 `다시 시도` 버튼을 띄운다(무한 로딩 없음).
6. 운동 탭 맨 위 히어로에는 **7개 부위 선택 칩(`가슴 · 하체 · 어깨 · 등 · 삼두 · 이두 · 유산소`)**이 항상 떠 있다(편집 모드, 오늘·과거 선택일). 예정 운동이 있으면 그 부위가 기본 선택되고, 없거나 다른 부위를 누르면 1탭으로 그 부위 대표운동·현재 주차 5/3/1 목표·예상 kcal가 바로 세팅된다. 예정 없이 `[▶ 루틴 시작]` → 완료하면 오늘 날짜 `workouts`에 `done` 운동(`<부위> 운동 (<대표운동명>)`, `id: uid('w')`, 현재 `HH:MM`, 부위별 예상 `burnedKcal`, Step 2 실제 세트 `detail`, `durationMin`)이 자동 생성되고 이번 주 운동 타일도 +1 된다. 이미 완료한 운동이 있어도 히어로·칩은 그대로 남아 하루에 여러 번 이어서 할 수 있다. `유산소` 칩은 예정 유산소에 연결되거나 기본 목표(감량기 `40분 · ~370 kcal` / 유지·증량 `30분 · ~250 kcal`)로 세팅되고, 히어로 안 `[✓ 유산소 완료]` 1탭으로 오늘 `done` 기록이 된다. [▶ 루틴 시작]으로 여는 루틴 트래커는 바텀시트가 아니라 **전용 풀스크린 운동 페이지**(`#workout-page`, 탭바·헤더 숨김)로 열린다. 상단 고정 헤더는 `← 나가기` · `부위 루틴` · `⏱ MM:SS` · `초기화`이고, 배경 터치·스와이프로 닫히지 않는다. 고정 5단계는 **1 웜업(2세트) → 2 메인(5/3/1 3세트, 여기서만 무게×횟수 입력 → `workout.detail`) → 3 보조 1(감량 5세트·8~10회) → 4 보조 2(5세트·10~12회) → 5 보조 3(4세트·12~15회)**이며 웜업·보조는 입력칸 없이 세트 카운터와 `✓ 세트 완료` 버튼만 쓴다(유지·증량기 6·6·5세트). 세트 간 휴식 타이머는 없고, 진행 상태(step·세트·메인 입력값·경과 시작 시각)는 이 기기(`localStorage` `fitness_wz_progress:<user>:<date>:<workoutId|부위>`)에 자동 임시저장되어 `← 나가기`·새로고침 후에도 히어로의 `▶ 루틴 이어하기` 버튼으로 이어진다. 루틴 완료 저장 또는 헤더 `초기화`를 누르면 삭제된다(본인 인증 상태에서만 저장, 관리자 타인 열람 중에는 입력칸 readonly·저장/임시저장 차단).
7. 상단 날짜를 누르면 기록이 있는 날을 표시하는 월간 달력이 열린다.

### 화면 구성 (하단 탭 5개)

| 탭 | 내용 |
|---|---|
| **요약** | 목표 설정 바(유형·목표 체중·D-day·하루 kcal) → 4겹 활동 링(칼로리·단백질·탄수화물·지방) + 당류·남은 칼로리 → 오늘 순 밸런스(적자/초과·이번 주 누적 적자) → 목표 체중 여정 그래프 |
| **식단** | 4겹 링·당류·남은 칼로리, 피클 채팅 안내 배너(`💬 식단은 피클 채팅에 보내면 자동 등록돼요` — 앱 내 `+ 식단 추가` 버튼 없음), 끼니별 아코디언(아침·점심·저녁·간식 — 탭하면 음식 목록 펼침), 기존 항목 수정·삭제(본인 PIN 잠금 해제 후 바로 편집) |
| **운동** | 맨 위 **4주 주기화 주차 개요 카드**(예: `4주차 · 디로딩 (관절 회복)` — 1~4주차 한글 요약: 볼륨 적응 (5회) / 중량 적응 (3회) / 고중량 피크 (5/3/1) / 디로딩 (관절 회복)) → 부위 1탭 선택 히어로(7칩 `가슴·하체·어깨·등·삼두·이두·유산소` → 대표운동·현재 주차 5/3/1 목표·예상 kcal 자동 세팅 → [▶ 루틴 시작] 풀스크린 5단계 루틴 트래커 — 웜업/메인/보조 1·2·3, 종목 선택·동작 이미지 없음, 메인만 무게×횟수 입력 · 유산소는 [✓ 유산소 완료] 1탭) → **이번 주 운동**(운동별 수행 횟수 타일 — 부위 타일을 누르면 그 부위의 이번 주 날짜별 기록 모달: 목표 vs 실제 2열·한쪽 원판 배지·완료 기록은 `✎ 수정`만 / 예정은 `✓ 완료`·`✎`·`✕`). 보조 운동 가이드·하단 긴 기록 카드는 없다. 루틴을 끝까지 마치면 연결된 예정 운동이 있으면 완료 갱신, 없으면 오늘 운동을 `done`으로 자동 생성하고 Step 2(메인) 실제 세트를 `workout.detail`에 반영 |
| **PR** | 대표운동별 PR 타일(PR·e1RM·성장 그래프), 4주 주기화(5/3/1) 가이드. PR 기록만 추적(일상·디로딩 무게는 제외) |
| **체성분** | 인바디 요약(체중·골격근량·체지방률), 에너지 밸런스, 3단 동적 인바디 변화 그래프(체중·골격근·체지방률), 측정 기록 |

### 주요 규칙 요약

- **식단**: 음식은 품목별 개별 항목으로 기록(시리얼+우유처럼 한 그릇에 섞은 건 1건 가능). 끼니는 `아침`·`점심`·`저녁`·`간식`. 앱에는 `+ 식단 추가` 버튼이 없고 식단은 피클 채팅(말·사진)으로 보내면 자동 등록되며, 앱에서는 수정·삭제만 한다.
- **목표 시트 탄단지 비율**: 기본 `5:2:3`(탄 50% · 단 20% · 지 30%) · 프리셋 `5:2.5:2.5` · `5:3:2` · `4:3:3` · `체중 기준`(단 1.8g/kg · 지 0.8g/kg · 나머지 탄수화물) · `직접 입력 %`(합계 100% 기준으로 비례 보정). 선택 즉시 하루 탄단지 g이 재계산되고 저장 시 `profile.macroRatio`·`macroMode`·`carbsPct/proteinPct/fatPct`와 `goals.carbs/protein/fat`이 함께 저장된다.
- **운동**: 근력 `detail`/`plan`은 `무게kg×횟수회` 형식만(`25kg×8회 · 30kg×8회`). 바벨·스미스머신 같은 **원판 종목은 한쪽 원판 무게(한쪽 5kg 단위, 최소 5kg, 빈 바 `0kg`)**로 적고, PR·e1RM은 바 20kg을 포함한 총중량으로 관리한다. 유산소는 시간만(`40분`).
- **5/3/1**: e1RM(Epley `무게×(1+횟수/30)`) → TM `e1RM×0.90`. 1주차 65/75/85%×5, 2주차 70/80/90%×3, 3주차 75%×5·85%×3·95%×1+, 4주차 디로딩 40/50/60%×5. 같은 주 같은 부위 2회차 이상은 메인 대신 경량 '2회차 보조' 3세트가 자동 목표로 붙는다.
- **에너지 밸런스**: 총 소비 = `baseTdee` + 그날 완료(`done`) 운동의 `burnedKcal` 합.
  - **오늘(진행 중)**: 유효 섭취 = `max(실제 섭취, goals.calories)` → 순 밸런스 = 유효 섭취 − 총 소비. 목표 이하로 먹는 동안은 목표 kcal 기준 적자(카드에 `목표 섭취 기준 · 운동 반영` 표기), 목표를 넘게 먹으면 실제 섭취로 즉시 반영(`목표 초과 반영`).
  - **어제 이전 확정 날짜**: 실제 섭취 − 총 소비(기록 있는 날만).
  - **이번 주 누적 적자(일~토)**: 과거 확정 날짜 + 오늘(유효 섭취 기준) 합산, 미래 날짜·예정 운동 제외. 식단 목표에는 운동 소모를 더하지 않는다.

---

## 앱 안 AI 기록 (Gemini Flash)

- 상단바에는 `AI 기록` 버튼이 없다(요약 | 도협 | 새로고침 | ?). 요약·식단·운동·체성분 탭 맨 위 안내 스트립을 누르거나, 요약·식단·체성분 탭 하단 `AI 식단·체중 입력` 바에 글·사진을 보내면 **AI 기록 채팅 시트**가 열린다. 말(텍스트)이나 사진으로 먹은 것·운동·체중·인바디·목표 칼로리를 보내면 Gemini 3.5 Flash Lite(`gemini-3.5-flash-lite`, `responseMimeType: application/json`, `thinkingConfig: { thinkingLevel: 'minimal' }`)가 `{ type: "meal" | "workout" | "inbody" | "goal" | "chat", ... }` JSON으로 정리해 카드로 보여주고, **`[기록 반영]` 한 번**으로 Firestore `fitness_users/{user}`에 저장돼 화면이 바로 갱신된다. 반영 전 `수정`으로 값을 고칠 수 있다.
- **매 요청 실시간 사용자 문맥 주입** — `aiBuildContext()`가 매 요청마다 현재 앱 `DATA`를 요약해 시스템 프롬프트에 넣는다: 오늘 날짜·현재 하루 목표(칼로리·탄단지·당 상한·방식)·목표 설정(유형·목표 체중·목표일·활동량·TDEE 기준일)·최신 체중/인바디·오늘 누적 섭취·오늘 운동, 그리고 **현재 `computeAdaptiveTdee` 결과(실측 추정 TDEE `tdee` · 권장 섭취 `recommended` · 일수 `n`, 데이터 부족이면 `null`)**와 **일반 활동 기반 `BMR × 활동계수` 추정 TDEE**. 그래서 "오늘 기준 추정 TDEE로 섭취 칼로리 바꿔줘" 같은 말에 정확한 숫자로 답한다.
- **목표 칼로리 변경(`goal`) — 허용 범위는 목표 칼로리뿐**: AI가 바꿀 수 있는 것은 하루 목표 칼로리(`mode: 'tdee' | 'fixed'`, `calories`)와, 사용자가 따로 말한 경우에만 탄단지(g 또는 비율 `macroRatio`)뿐이다. `mode: 'tdee'`는 앱이 현재 실측 추정 TDEE의 권장 섭취 칼로리를 직접 적용하고 `calorieMode: 'tdee'`로 저장하며, `mode: 'fixed'`는 말한 고정 칼로리(800~6,000 kcal)를 `calorieMode: 'fixed'`로 저장한다. 칼로리만 바꾸면 기존 앱 목표 비율(또는 체중 기준)대로 탄단지 g을 비례 재계산하고, 비율을 말하면(예: `4:3:3`) 그 비율로 g을 계산해 `macroPreset`·`macroRatio`·`carbsPct/proteinPct/fatPct`까지 함께 저장한다. **목표 체중(`targetWeightKg`)·목표일(`targetDate`)·목표 유형(`goalType`)·활동량(`activityLevel`)·당 상한(`sugarLimit`) 등 나머지 프로필/설정 필드는 프롬프트와 반영 로직(`aiSaveGoal`) 모두에서 잠겨 있어 AI 응답에 들어 있어도 무시**하고, 그런 요청은 chat으로 "목표 설정에서 직접 바꿔 주세요"라고 안내한다. 실측 추정 TDEE가 아직 `null`(수집 중)이면 `tdee` 모드를 쓰지 않는다.
- **503 자동 재시도**: Worker/직접 Gemini 호출이 `HTTP 503` 또는 `UNAVAILABLE`·`high demand`·`overloaded`로 응답하면 에러를 바로 띄우지 않고 **1.2초 → 2.5초** 기다렸다 **최대 2회(총 3번 시도)** 자동 재시도한다. 기다리는 동안 타이핑 줄에 `AI 서버가 잠시 붐벼 다시 시도 중...`을 보여 주고, 3번 모두 실패할 때만 `AI 서버가 잠시 붐비고 있어요` 오류 카드를 띄우며 횟수를 되돌린다.
- **개인 식단·운동 패턴 자동 기억(`DATA.aiMemory`)**: `[기록 반영]`할 때마다 식단 품목·운동을 이름 기준으로 `{ name, serving, kcal, protein, carbs, fat, count, kind, lastAt }`로 누적해 **빈도→최근 순 상위 20개**를 이 계정(Firestore 문서)에 저장한다. 매 Gemini 요청의 시스템 프롬프트에 이 목록을 넣어, `아침 그거`·`더단백`·`평소 프로틴`처럼 짧게 말해도 본인이 먹던 제품·분량·영양성분으로 먼저 매칭된다. `AI 설정`에서 기억된 항목 수(`개인 기억 (음식·운동) N개`)를 확인하고 `기억 초기화 (N개)` 버튼으로 비울 수 있다.
- AI 기록 시트는 **말+사진 기록**이다 — 하단 입력줄 왼쪽 사진 아이콘 1개(`accept="image/*" multiple`, `capture` 미지정 → iOS에서 앨범·카메라 둘 다 선택)로 한 번에 최대 4장까지 고르고, 브라우저에서 긴 변 **1024px · JPEG 0.85**로 압축해 썸네일 미리보기(✕ 제거 · `N/4` 배지)로 보여 준 뒤 Gemini `inlineData` parts로 모두 전달한다. 카메라/앨범/고화질 3줄 툴바는 없다. 빈 상태 문구는 `말이나 사진으로 기록해요`. 사진이 4장을 넘으면 앞 4장만 첨부하고 안내 토스트를 띄운다.
- 식단은 **생활 단위**만 쓴다(`공기·인분·컵·개·조각·주먹·접시·팩·봉·장·줄·잔` 등, `g`/`ml` 단독 표기 금지). 나물·김치·무침 같은 반찬류는 `주먹`(예: 콩나물무침 1 주먹, 김치 0.5 주먹) 또는 `접시`를 우선 쓰고, 스팸·두부·계란말이는 `조각`, 소시지는 `알`로 센다. Gemini는 항목마다 `unit`·`servings`·`baseKcal`·`baseCarb`·`baseProtein`·`baseFat`·`baseSugar`(1단위 기준)를 반환하고, 카드에는 `쌀밥 · 0.5 공기 (155 kcal)`처럼 표시된다. `×0.3 / ×0.5 / ×0.7 / ×1 / ×1.5 / ×2` 칩과 `− / +`(0.25 단위)로 `servings`를 바꾸면 `base × servings`로 kcal·탄단지·당류가 자동 재계산된다(`수정`에서 단위·수량·kcal 직접 입력도 가능).
- 하루 **50회/사용자** 제한(`오늘 남은 AI 횟수: N / 50회`). 이 기기 `localStorage`에서 세고, 프록시 응답 헤더 `X-AI-Remaining`이 있으면 그 값에 맞춘다.
- **요약·식단·체성분 탭 하단(탭 바 바로 위) 접이식 `AI 식단·체중 입력` 바** — 기본은 도톰한 1줄 접힘 바(54px · 오렌지 스파크 · `AI 식단·체중 입력` · 예시 힌트 `예: 현미밥 반 공기, 인바디 사진` · 펼침 화살표). 탭하면 끼니 칩(`자동` / `아침` / `점심` / `저녁` / `간식`, 기본 `자동`) + 입력칸 왼쪽 사진 아이콘(`accept="image/*" multiple`, `capture` 없음) + 텍스트 입력칸 + 전송 버튼이 펼쳐진다. 사진은 최대 4장까지 고르고 1024px·JPEG 0.85로 압축해 바 위 가로 스크롤 썸네일(✕ 제거 · `N/4` 배지)로 보여 주며, 텍스트 없이 사진만 보내도 AI 기록 시트가 열려 Gemini `inlineData`로 전달된다(4장 초과 선택은 앞 4장만 첨부 + 안내 토스트). 보내면(버튼 또는 Enter) AI 기록 시트가 열리며 계산 카드가 뜨고 `[기록 반영]` 1탭으로 저장된다. 끼니를 고르면(예: 밤에 미뤄 적는 `점심`) 프롬프트의 `지정 끼니`와 응답 `mealType` 보정으로 그 끼니가 강제되고, `자동`이면 보내고 나서 다시 `자동`으로 돌아간다.
- **개발자 API 키는 `index.html`에 절대 넣지 않는다.** `AI 기록 → AI 설정`에서 **내 Gemini API 키**를 넣으면 그 키(BYOK · `localStorage`에만 저장)로 먼저 연결하고, 키가 없으면 Cloudflare Workers 프록시(`WORKER_URL = https://fitness-gemini-proxy.qkr29151202.workers.dev`, 2026-12-28 배포)로 동작한다. 워커는 시크릿 `GEMINI_API_KEY`와 KV `RATE_KV`(일일 50회 카운터 · 2일 TTL)로 동작하며 CORS는 `https://qkr29151202-png.github.io`만 허용한다([worker/](worker/README.md)).

---

## AI·자동화로 기록하기

AI 어시스턴트가 식단·운동을 대신 기록할 때는 **[AI_GUIDE.md](AI_GUIDE.md)** 를 먼저 읽는다. 핵심 규칙:

1. `fitness_users/{닉네임}` 문서를 **GET으로 먼저 읽어** `updateTime`을 확인한다.
2. `POST documents:commit`에 `writes[0].updateMask.fieldPaths`(바꿀 날짜/필드만)와 `writes[0].currentDocument.updateTime` 선조건을 걸어 **부분 업데이트**만 한다. 전체 덮어쓰기 금지.
3. 배열(`meals`, `workouts` 등)은 읽은 전체를 유지하고 대상 항목만 바꿔 보낸다.
4. 커밋 후 다시 GET해서 검증한다.

### `scripts/fitness_quick.py`

위 규칙을 구현한 범용 원커맨드 유틸리티(Python 3.9+, 표준 라이브러리). `--user`로 어떤 닉네임 계정이든 다룬다(생략 시 환경변수 `FITNESS_USER`, 없으면 `도협`).

```bash
# 식단 추가
python3 scripts/fitness_quick.py --user {닉네임} add-meal \
  --date 2026-12-23 --meal 점심 --time 12:10 \
  --name "닭가슴살 도시락" --amount "1개" \
  --kcal 560 --carbs 62 --protein 42 --fat 14 --sugar 6 --dry-run

# 예정 운동 완료 처리
python3 scripts/fitness_quick.py --user {닉네임} complete-workout \
  --date 2026-12-23 --match 유산소 --detail 40분 --kcal 370 --dry-run

# 운동 추가(예정/완료)
python3 scripts/fitness_quick.py --user {닉네임} add-workout \
  --date 2026-12-23 --time 21:30~22:10 --focus 유산소 \
  --title "유산소 40분 (계단 등)" --plan 40분 --status planned --dry-run

# 식단 삭제 (id 완전 일치 또는 name/meal/time 부분일치가 정확히 1건일 때만)
python3 scripts/fitness_quick.py --user {닉네임} delete-meal \
  --date 2026-12-23 --match 아메리카노 --dry-run

# 운동 삭제 (id 완전 일치 또는 focus/title/time 부분일치가 정확히 1건일 때만)
python3 scripts/fitness_quick.py --user {닉네임} delete-workout \
  --date 2026-12-23 --match 유산소 --dry-run
```

- `--dry-run`은 조회만 하고 커밋 본문·변경 결과·그날 요약을 보여 주며 **아무것도 쓰지 않는다**. 항상 `--dry-run`으로 먼저 확인한다.
- `delete-meal`·`delete-workout`은 후보가 정확히 1건일 때만 삭제하고, 0건이거나 2건 이상이면 후보 목록을 출력하고 종료 코드 `2`로 끝난다(추측 삭제 없음).
- `--user`는 서브커맨드 앞뒤 어디에나 둘 수 있다.
- 인바디·목표·PR 등 스크립트가 다루지 않는 필드는 [AI_GUIDE.md](AI_GUIDE.md)의 스키마와 같은 `updateMask` + `updateTime` 규칙으로 REST 커밋한다.

---

## 데이터 저장 구조

- Firestore 프로젝트 `fitness-log-bf1c3`(`asia-northeast3`, 테스트 모드 — 운영 전 보안 규칙 정비 필요) · 문서 `fitness_users/{userId}`
- 앱이 쓰는 문서 구조: `{ userId, nickname, pinAlgo, pinSalt, pinHash, createdAt, updatedAt, data }`
  - `data`는 아래와 같은 구조: `profile`, `goals`, `presets`, `days["YYYY-MM-DD"].meals[]`, `days["YYYY-MM-DD"].workouts[]`, `inbody`, `program`
  - 필드 상세는 [AI_GUIDE.md](AI_GUIDE.md) 3장 참고
- PIN은 `pinSalt + ':' + PIN`의 SHA-256 해시만 저장한다(평문 없음). 프론트엔드 잠금이며, 문서 접근 자체는 Firestore 보안 규칙이 담당한다 — 민감 정보 용도로 쓰지 않는다.
- 오프라인·SDK 로드 실패 시 `localStorage` 캐시로 동작한다.
- `data.json`은 개인 기록 없이 빈 예시 템플릿만 둔다(`?mode=personal` 폴백 화면용).
- `{userId}`는 `?user=` 값을 NFC 정규화·앞뒤 공백 제거·공백→`-`·`/\#?%&` 제거·최대 40자로 바꾼 값이다.

---

## 파일

| 파일 | 설명 |
|---|---|
| `index.html` | 앱 본체 (HTML/CSS/JS 단일 파일) |
| `AI_GUIDE.md` | AI 어시스턴트용 퀵 스타트 · Firestore REST 규격 · 스키마 상세 |
| `scripts/fitness_quick.py` | 범용 빠른 입력 스크립트 (`add-meal` / `complete-workout` / `add-workout` / `delete-meal` / `delete-workout`, `--user`, `--dry-run`) |
| `worker/` | Cloudflare Workers Gemini Flash 프록시 (`gemini-proxy.js` · `wrangler.toml` · `README.md`) |
| `data.json` | 빈 예시 템플릿 |
| `manifest.json`, `icon-*.png`, `apple-touch-icon.png`, `favicon-32.png` | PWA·홈 화면 아이콘 |

---

## 개발·배포

- 소스(기본 브랜치): `main` — `index.html`을 수정한다.
- 배포: GitHub Pages(`Deploy from a branch` → `gh-pages` / root). `main`에 커밋한 뒤 두 브랜치를 함께 푸시한다.

```bash
git add -A && git commit -m "..." && git push origin main && git push origin main:gh-pages
```

- GitHub Pages HTML 캐시가 약 10분이라 수정 직후 홈 화면 앱이 구버전을 잡을 수 있다.
  - **배포할 때마다** `index.html` `<head>`의 `<meta name="app-version" content="YYYYMMDD-HHMM">` 값을 새 시간으로 고쳐 올린다.
  - 앱은 페이지 로드·포그라운드 복귀(`visibilitychange`, 30초 쿨다운) 때 `fetch(location.pathname + '?_=' + Date.now(), {cache:'no-store'})`로 서버 HTML의 `app-version`을 비교해, 다르면 기존 쿼리(`?user=...`)를 유지한 채 `?v=<서버버전>`으로 즉시 `location.replace`한다(`sessionStorage` `fitness_app_reload_ver`로 같은 버전 무한 리로드 방지).
  - 상단 `🔄 새로고침` 버튼은 `cache:'no-store'`로 버전을 확인한 뒤 새 버전이면 그 버전으로, 버전이 같아도 페이지를 강제 리로드한다(버전 확인 실패 시에만 기존 기록 새로고침으로 폴백).
