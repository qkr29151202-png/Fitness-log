# 득근득근 — AI 어시스턴트용 퀵 스타트 & 스키마 규격

**Guide Version: v10 (2026-12-30)**

> 다른 AI는 이 버전을 기억해 두었다가 `index.html`의 `ai-guide-version`이 바뀔 때만 이 문서를 다시 읽으면 됨.

> **한눈에**: 앱은 GitHub Pages 정적 페이지이고, 기록은 Firebase Firestore의 `fitness_users/{닉네임}` 문서 `data` 필드에 저장된다.
> 모든 자동화(AI 어시스턴트·스크립트)는 **① GET으로 현재 문서 읽기 → ② 바꿀 날짜/필드만 `updateMask`로 `documents:commit` → ③ 다시 GET해서 검증** 순서로만 쓴다. 전체 문서 덮어쓰기는 금지다.

---

## 1. 접속 정보

| 항목 | 값 |
|---|---|
| 앱 URL | `https://qkr29151202-png.github.io/Fitness-log/?user={닉네임}` |
| Firestore 문서 | `fitness_users/{닉네임}` (프로젝트 `fitness-log-bf1c3`, DB `(default)`) |
| REST GET | `https://firestore.googleapis.com/v1/projects/fitness-log-bf1c3/databases/(default)/documents/fitness_users/{닉네임}` |
| REST 쓰기 | `POST https://firestore.googleapis.com/v1/projects/fitness-log-bf1c3/databases/(default)/documents:commit` |
| 인증 | 없음(현재 Firestore 테스트 모드) — 본인·허가된 사용자의 문서만 다룬다 |
| 시간대 | 날짜 키는 한국 시간(`Asia/Seoul`) 기준 `YYYY-MM-DD` |

- `{닉네임}`은 문서 ID와 같다. 앱은 `?user=` 값을 **NFC 정규화 → 앞뒤 공백 제거 → 공백을 `-`로 → `/\#?%&` 제거 → 최대 40자**로 바꿔 문서 ID로 쓴다(예: `홍 길동` → `홍-길동`). URL 경로에는 퍼센트 인코딩한다(`도협` → `%EB%8F%84%ED%98%91`).
- 앱은 `?user={닉네임}`로 들어가면 **🔒 PIN 잠금 화면**이 먼저 뜨고, PIN을 풀기 전에는 이름 외 개인 데이터가 화면에 그려지지 않는다. 4자리 PIN을 한 번 맞히면 그 기기(`localStorage`)에 영구 저장되어 다음부터 PIN 없이 바로 **편집 모드**로 열린다(별도 열람 모드·`&edit=1` 없음). 관리자(도협) 세션에서 `전체 사용자 보기`로 다른 사용자 공간을 열면 PIN 없이 **읽기 전용**으로만 열람한다. AI는 앱 화면을 거치지 않고 Firestore REST를 직접 쓰므로 PIN을 알 필요도, 쓰지도 않는다.
- 앱의 관리자 `전체 사용자 목록`은 Firestore REST 컬렉션 GET(`.../documents/fitness_users?pageSize=100`, `nextPageToken` 페이지네이션)을 먼저 쓰고, 실패할 때만 Firebase JS SDK 목록 조회를 3초 타임아웃으로 폴백한다. 화면은 10초 안전 타임아웃 뒤 오류와 `다시 시도`를 띄운다(2026-12-26 iOS PWA 무한 로딩 수정). 목록 조회는 읽기 전용 GET만 한다.
- 아직 없는 사용자는 앱에서 먼저 `?user={닉네임}`으로 들어가 닉네임 + 4자리 PIN으로 공간을 만든 뒤에 문서가 생긴다(문서가 없으면 GET이 404).

---

## 2. 필수 안전 규칙 (반드시 지킬 것)

1. **쓰기 전에 반드시 GET**으로 현재 문서를 읽어 최신 `updateTime`을 확보한다.
2. 쓰기는 `POST documents:commit`의 write 1건으로 한다.
   - `writes[0].update.name`: `projects/fitness-log-bf1c3/databases/(default)/documents/fitness_users/{닉네임}`
   - `writes[0].update.fields`: **바꿀 필드만** (중첩 map은 `data.days` → `YYYY-MM-DD` → `meals`처럼 감싸는 구조를 포함)
   - `writes[0].updateMask.fieldPaths`: **바꿀 경로만**
   - `writes[0].currentDocument.updateTime`: 1에서 읽은 `updateTime` 값(낙관적 선조건)
3. **전체 덮어쓰기 금지** — 문서 전체를 `fields`에 넣거나, `updateMask`를 생략하거나 `*`로 두지 않는다.
4. **배열 필드(`meals`, `workouts`, `inbody.history`, `program.lifts`, `presets`)는 `updateMask`가 배열 전체를 교체**한다. GET에서 읽은 그날 배열을 복사해 대상 항목만 추가·수정한 **전체 배열**을 쓴다. 같은 날짜·같은 배열의 다른 항목은 반드시 그대로 유지한다.
5. 쓰기 직후 **다시 GET**해서 바뀐 항목이 정확한지, 다른 날짜(`days`의 다른 키)와 다른 배열이 그대로인지 검증한다.
6. `409 FAILED_PRECONDITION`(updateTime 불일치)이면 1번(GET)부터 다시 한다. 재시도 전 문서가 그사이 어떻게 바뀌었는지 확인한다.
7. 날짜별 필드 경로는 **백틱**으로 감싼다: ``data.days.`2026-12-23`.meals``. (백틱을 빼면 `2026-12-23`이 하이픈 경로 식별자로 잘못 해석될 수 있다.)
8. 함께 갱신하는 필드: `data.updatedAt`(UTC ISO 문자열, 예 `2026-12-23T00:00:00.000000Z`)과 최상위 `updatedAt`. 항목의 `updatedAt`은 한국시간 오프셋이 붙은 ISO 문자열(예 `2026-12-23T08:00:00+09:00`)을 쓴다.
9. 최상위의 `userId`, `nickname`, `pinAlgo`, `pinSalt`, `pinHash`, `createdAt` 등 **계정·인증 필드는 읽기·수정 대상이 아니다. 건드리지 않는다.**
10. 다른 사용자의 문서는 읽거나 쓰지 않는다(허가받은 경우 제외).
11. 수치 추정치(칼로리·탄단지·소모 칼로리)를 넣을 때는 사용자가 말한 값·라벨·표시된 값을 우선하고, 임의로 만들어 낸 값을 사실처럼 넣지 않는다.

### 커밋 요청 본문 뼈대

```json
{
  "writes": [
    {
      "update": {
        "name": "projects/fitness-log-bf1c3/databases/(default)/documents/fitness_users/{닉네임}",
        "fields": {
          "updatedAt": { "stringValue": "2026-12-23T00:00:00.000000Z" },
          "data": {
            "mapValue": {
              "fields": {
                "updatedAt": { "stringValue": "2026-12-23T00:00:00.000000Z" },
                "days": {
                  "mapValue": {
                    "fields": {
                      "2026-12-23": {
                        "mapValue": {
                          "fields": {
                            "meals": {
                              "arrayValue": {
                                "values": [
                                  { "mapValue": { "fields": { "...기존 항목 그대로...": { "stringValue": "..." } } } },
                                  { "mapValue": { "fields": { "...새 항목...": { "stringValue": "..." } } } }
                                ]
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      },
      "updateMask": {
        "fieldPaths": ["data.days.`2026-12-23`.meals", "data.updatedAt", "updatedAt"]
      },
      "currentDocument": { "updateTime": "2026-12-22T23:05:35.251126Z" }
    }
  ]
}
```

### Firestore REST 값 표기

- 문자열 `{"stringValue": "..."}`, 정수 `{"integerValue": "8"}`(문자열로), 소수 `{"doubleValue": 1.5}`, 불리언 `{"booleanValue": true}`, 없음 `{"nullValue": null}`
- map `{"mapValue": {"fields": {...}}}`, 배열 `{"arrayValue": {"values": [...]}}`
- 기존 데이터에는 숫자가 `stringValue`로 저장된 경우가 있다(예 `"kcal": "580"`). 앱은 `Number()`로 읽으므로 둘 다 동작하지만, **새로 쓰는 숫자는 `integerValue`/`doubleValue`**를 권장한다.

---

## 3. 문서 구조

문서 최상위:

```
fitness_users/{닉네임}
├─ userId, nickname, pinAlgo, pinSalt, pinHash, createdAt   ← 계정 필드(절대 수정 금지)
├─ updatedAt                                                ← 최상위 갱신 시각(UTC ISO)
└─ data                                                     ← 앱의 모든 기록
   ├─ updatedAt
   ├─ profile   { name, weightKg, heightCm, baseTdee, targetWeightKg, targetWeeklyKg, targetDate, sex, activityLevel }
   ├─ goals     { calories/dailyKcal, carbs/carbsG, protein/proteinG, fat/fatG, sugarLimit, ... }
   ├─ presets   [ { id, name, kcal, carbs, protein, fat, sugar } ]
   ├─ days      { "YYYY-MM-DD": { meals: [...], workouts: [...] } }
   ├─ inbody    { source?, standardWeightKg, latest, history: [...] }
   └─ program   { mode, currentWeek, cycles, lifts: [...], routine }
```

앱(2026-12 기준)이 읽는 주요 `data` 키는 위와 같다. 새 필드를 만들기보다 아래 규격의 필드를 채우고, 없는 하위 키는 앱이 기본값으로 채운다는 점을 알아 둔다.

---

### 3.1 식단 — `data.days["YYYY-MM-DD"].meals[]`

| 필드 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `id` | string | ✔ | `m-YYYYMMDD-NN` (예 `m-20261223-01`). 그날 기존 meals에서 가장 큰 NN + 1, 2자리로 채운다. `id`가 없는 기존 항목은 앱이 `m-YYYYMMDD-(순번+1)`을 부여한다. |
| `meal` | string | ✔ | `아침` · `점심` · `저녁` · `간식` 중 하나 |
| `time` | string | 권장 | 24시간 `HH:MM` (예 `12:10`) |
| `name` | string | ✔ | 음식 이름 (예 `닭가슴살 도시락`) |
| `amount` | string |  | 분량 문구 (예 `1개`, `1공기`, `1인분`) |
| `note` | string |  | 메모 (선택, 비어 있으면 생략 가능) |
| `kcal` | number | ✔ | 열량(kcal) |
| `carbs` | number |  | 탄수화물(g) |
| `protein` | number |  | 단백질(g) |
| `fat` | number |  | 지방(g) |
| `sugar` | number |  | 당류(g) |
| `updatedAt` | string | ✔ | ISO 문자열 (예 `2026-12-23T12:10:00+09:00`) |

**입력 규칙**
- **음식 품목별로 개별 항목을 만드는 것을 권장**한다. 끼니 카드 안에서 품목 목록이 펼쳐지고, 탄단지·당류 합산이 끼니와 하루 요약에 쓰이기 때문이다.
- **앱 식단 탭에는 `+ 식단 추가` 버튼이 없다** — 식단은 피클 채팅(말·사진)으로 받아 `scripts/fitness_quick.py add-meal` 등으로 반영하고, 앱에서는 기존 항목 수정·삭제만 한다.
- **추가 버튼은 모든 탭에서 없앴다** — 식단 탭 `+ 식단 추가`, 운동 탭 `+ 운동 추가`, PR 탭 `+ 대표운동 PR 추가`, 체성분 탭 `+ 인바디 기록` 버튼이 없다. 새 식단·운동·인바디·대표운동 PR은 피클 채팅으로 요청해 Firestore에 반영하고, 앱에서는 기존 항목의 수정(✎)·삭제(✕)만 한다.
- 단, **시리얼+우유처럼 한 그릇에 섞어 먹는 경우는 1건**으로 적어도 된다.
- 끼니는 `아침`·`점심`·`저녁`·`간식` 네 가지뿐이다.
- 예시:

```json
{
  "id": "m-20261223-01",
  "meal": "점심",
  "time": "12:10",
  "name": "닭가슴살 도시락",
  "amount": "1개",
  "note": "편의점",
  "kcal": 560,
  "carbs": 62,
  "protein": 42,
  "fat": 14,
  "sugar": 6,
  "updatedAt": "2026-12-23T12:10:00+09:00"
}
```

- 하루 식단 합계는 그날 meals의 `kcal`·`carbs`·`protein`·`fat`·`sugar` 단순 합이다.
- updateMask 경로: ``data.days.`2026-12-23`.meals``
- 추가는 "기존 배열 + 새 항목", 수정·삭제는 "기존 배열에서 대상 항목(보통 `id` 일치)만 교체·제거한 전체 배열"을 보낸다.

---

### 3.2 운동 — `data.days["YYYY-MM-DD"].workouts[]`

| 필드 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `id` | string | ✔ | `w-YYYYMMDD-NN` (예 `w-20261223-01`). id가 없으면 앱이 `w-YYYYMMDD-(순번+1)` 부여. |
| `time` | string | ✔ | 시간대. `06:50~07:30`, `18:10~19:00` 같은 범위, `HH:MM`, 또는 `아침`·`점심`·`저녁`·`야간` 같은 말 |
| `focus` | string | ✔ | 부위·종류: `가슴` · `등` · `하체` · `어깨` · `이두` · `삼두` · `유산소` 등 (예: `팔`, `전신`, `복근`) |
| `title` | string | ✔ | 운동 제목 (예 `하체 운동`, `벤치프레스`, `유산소 40분 (계단 등)`) |
| `plan` | string |  | **목표** 세트. 비우거나 각주만 두면 앱이 대표운동 PR·주차로 자동 목표(3세트)를 만든다. |
| `detail` | string |  | **실제** 수행 기록. `planned`일 때는 비워 둔다. |
| `burnedKcal` | number |  | 소모(예정이면 예상) 칼로리 |
| `status` | string | ✔ | `planned`(예정) 또는 `done`(완료). 값이 없으면 앱은 완료로 본다. |
| `updatedAt` | string | ✔ | ISO 문자열 (예 `2026-12-23T07:30:00+09:00`) |

**상태 규칙**
- `planned`: 예정 배지, 왼쪽 `목표` 열에 `plan`, 오른쪽 `실제` 열은 `— 운동 전`. 실제로 한 뒤에는 `status: "done"`, `detail`(실제 기록), `burnedKcal`(필요 시)를 채우고 **`plan`은 지우지 않는다**.
- `done`: `detail`이 실제 기록으로 표시되고, `plan`이 있으면 목표/실제 2열로 나란히 보인다.

**입력 형식 (앱의 저장 전 검증과 같은 규칙 — 어기면 앱 입력 시트에서 거부된다)**
- 세트 구분자는 `·`(가운뎃점), `/`, `,`, 줄바꿈을 쓴다.
- **근력**: 세트 토큰은 `무게kg×횟수회` 형식만 허용한다. 예 `25kg×8회`, `30kg×8`, `0kg×10회`, `50kg×9회 PR`
  - 시간(`분`·`시`·`~`), 종목명, `한쪽` 문구는 넣지 않는다 → `"근력 운동은 '무게kg×횟수회' 형식만 입력할 수 있습니다. 시간·종목명·'한쪽' 문구는 빼주세요 (예: 25kg×8회 · 30kg×8회)."`
  - 예: `"25kg×8회 · 30kg×8회 · 30kg×8회"`
- **원판 종목(바벨·스미스머신)**: 운동 탭의 `plan`·`detail` 무게는 **한쪽 원판 무게(per-side)**로 적고 **5kg 단위(0, 5, 10, 15, 20…)**만 허용한다. `0kg`은 빈 바(바 20kg).
  - 예: 스쿼트 `20kg×5회` = 한쪽 20kg → 총 60kg(바 20kg + 양쪽 20kg×2)
  - 원판 종목 판별(앱 기준): `스미스` 또는 `벤치|스쿼트|데드리프트|바벨|밀리터리|오버헤드|숄더프레스|티바|t바|레그프레스|굿모닝`이 이름/제목에 있고, `덤벨|케이블|렛풀|랫풀|푸쉬다운|푸시다운|풀다운|풀업|푸쉬업|푸시업|딥스|맨몸|싯업|플랭크|크런치|레그익스텐션|레그컬|레그레이즈|페크|버터플라이|풀오버|어시스트|런지|스텝업|브릿지|머신`(스미스 제외)은 원판 종목이 아니다.
  - 원판이 아닌 종목(덤벨·케이블·머신·맨몸)은 총중량을 그대로 적는다.
  - **PR·e1RM·성장 그래프(`program.lifts`)는 바 20kg을 포함한 총중량**이다. 운동 탭 목표·세트 표시만 한쪽 원판 무게로 바뀐다. 두 값을 섞지 않는다.
  - 예: `"10kg×5 · 15kg×5 · 20kg×5"` (한쪽 원판 무게)
- **유산소**(`focus === "유산소"` 또는 제목에 `유산소|러닝|계단|사이클|걷기|트레드밀|running|cycle|walk|treadmill`): 시간·거리 토큰만 허용한다. 예 `40분`, `30분`, `1시간 20분`, `5km`. `kg`·`×N회` 등이 있으면 → `"유산소 운동은 시간(예: 40분)만 입력할 수 있습니다."`
  - 예: `detail: "40분"`, `plan: "40분"`
- `plan`에 세트 라인이 없고 각주만 있거나 비어 있으면(예 `4주차 디로딩`) 앱이 자동 목표를 덧붙인다. 자동 목표 규칙은 3.3 `program` 참고.

**예시 — 예정/완료**

```json
{
  "id": "w-20261223-01",
  "time": "06:50~07:30",
  "focus": "가슴",
  "title": "가슴 운동 (5/3/1 1주차)",
  "plan": "10kg×5 · 15kg×5 · 20kg×5",
  "detail": "",
  "burnedKcal": 180,
  "status": "planned",
  "updatedAt": "2026-12-23T06:30:00+09:00"
}
```

```json
{
  "id": "w-20261223-01",
  "time": "06:50~07:30",
  "focus": "가슴",
  "title": "가슴 운동 (5/3/1 1주차)",
  "plan": "10kg×5 · 15kg×5 · 20kg×5",
  "detail": "10kg×5회 · 15kg×5회 · 20kg×8회",
  "burnedKcal": 200,
  "status": "done",
  "updatedAt": "2026-12-23T07:32:00+09:00"
}
```

- updateMask 경로: ``data.days.`2026-12-23`.workouts``

---

### 3.3 프로그램 — `data.program`

```json
{
  "mode": "531",
  "currentWeek": { "start": "2026-12-21", "cycleWeek": 1 },
  "cycles": [
    { "week": 1, "label": "적응",   "repsSets": "8~10회 × 3세트", "pct": [70, 80],  "pctLabel": "70~80%",   "rir": "RIR 2~3", "note": "자세·볼륨" },
    { "week": 2, "label": "과부하", "repsSets": "6~8회 × 4세트",  "pct": [80, 90],  "pctLabel": "80~90%",   "rir": "",        "note": "세트·반복 증량" },
    { "week": 3, "label": "피크/PR","repsSets": "3~5회 × 3~4세트","pct": [90, 100], "pctLabel": "90~100%",  "rir": "RIR 0~1", "note": "최고 기록 도전" },
    { "week": 4, "label": "디로딩", "repsSets": "6~8회 × 3세트",  "pct": [60, 70],  "pctLabel": "60~70%",   "rir": "",        "note": "무게·세트 60~70% 회복" }
  ],
  "lifts": [
    {
      "id": "bench",
      "name": "벤치프레스",
      "muscle": "가슴",
      "pr": { "weight": 100, "reps": 9 },
      "history": [ { "date": "2026-12-22", "weight": 100, "reps": 9 } ],
      "sideNote": "한쪽 20~25kg",
      "createdAt": "2026-12-22T05:00:00.000Z"
    }
  ],
  "routine": {
    "weekday": { "days": "월~금", "label": "평일 새벽 운동", "time": "06:50 ~ 07:30" },
    "protein": [ { "time": "10:00", "label": "프로틴 1병" } ]
  }
}
```

| 필드 | 설명 |
|---|---|
| `mode` | `"531"`(기본, **파워리프팅 (5/3/1)** · 짐 웬들러 5/3/1 4주 주기화) 또는 `"hypertrophy"`(**파워빌딩 (근비대)** · 파워빌딩 5세트: 예열 2 + 탑 1 + 백오프 2). 기본이면 `"531"`로 둔다. 앱 화면에는 `파워리프팅 (5/3/1)` / `파워빌딩 (근비대)`로 표시된다 — 운동 탭 주차 배너 모드 배지 버튼 → `운동 프로그램 모드` 선택 시트, PR 탭 `목표 방식` 토글. 전환해도 운동·PR·RIR 기록과 주차는 그대로이고 메인 목표 세트 구성만 바뀐다(앱은 최소 1사이클 3~4주 유지를 권장). |
| `currentWeek.start` | 그 주의 **월요일** 날짜(`YYYY-MM-DD`). 4주 주기는 이 주를 기준으로 ±주차를 계산해 1→2→3→4를 순환한다. |
| `currentWeek.cycleWeek` | `start` 주가 몇 주차인지 `1`~`4`. |
| `cycles` | 4주 정의(레거시 모드의 권장 비율·반복·세트). 기본값은 위 표와 같다. |
| `lifts` | 대표운동 PR 목록. `pr.weight`는 **바 20kg 포함 총중량(kg)**, `pr.reps`는 횟수. `id`는 보통 `bench`·`squat`·`ohp`·`row`·`pushdown`·`curl` 같은 슬러그, `muscle`은 부위(`가슴`,`하체`,`어깨`,`등`,`삼두`,`이두` 등). `history`는 **PR 전용** 성장 그래프 점 `{date, weight, reps}` — 같은 날짜는 갱신, 다른 날짜는 누적, 날짜 오름차순 정렬. 일상 운동 기록·디로딩 무게는 넣지 않는다. `sideNote`·`createdAt`·`updatedAt`은 선택. |
| `routine` | 주간 루틴·프로틴 시간 표시용(선택) |

#### 5/3/1 계산 규칙 (앱 자동 목표)

- `e1RM`(추정 1RM, Epley) = `weight × (1 + reps / 30)` (reps ≤ 1이면 `weight`). 표시는 총중량 정수 반올림.
- `TM`(Training Max) = `e1RM × 0.90`
- 주차별 메인 세트(3세트, 마지막 세트는 AMRAP `+`):

| 주차 | 비율 × 횟수 |
|---|---|
| 1주차 (5s) | 65%×5 · 75%×5 · 85%×5+ |
| 2주차 (3s) | 70%×3 · 80%×3 · 90%×3+ |
| 3주차 (5/3/1) | 75%×5 · 85%×3 · 95%×1+ |
| 4주차 (디로딩) | 40%×5 · 50%×5 · 60%×5 |

#### 근비대(`mode: "hypertrophy"`) 계산 규칙 — 파워빌딩 5세트(예열 2 + 탑 1 + 백오프 2)

- 기준은 5/3/1과 같은 `TM = e1RM × 0.90`. 무게 변환도 같다 — 원판 종목은 한쪽 원판 5kg 단위(최소 5kg), 비원판은 총중량 2.5kg 단위.
- 1~3주차는 5세트: 예열 2세트(4회 · 3회, 목표 RIR 4 · 3) → 3세트 **탑세트 AMRAP `6+`**(목표 RIR 1 → 3주차 0~1) → 백오프 2세트(8회, 목표 RIR 2 → 3주차 1~2).

| 주차 | 비율 × 횟수 (5세트) |
|---|---|
| 1주차 (적응) | 70%×4 · 77.5%×3 · 82.5%×6+ · 70%×8 · 70%×8 |
| 2주차 (과부하) | 72.5%×4 · 80%×3 · 85%×6+ · 72.5%×8 · 72.5%×8 |
| 3주차 (피크) | 75%×4 · 82.5%×3 · 87.5%×6+ · 75%×8 · 75%×8 |
| 4주차 (디로딩) | 50%×5 · 55%×5 · 60%×5 (3세트 · AMRAP 없음 · RIR 4+) |

- 목표 문구 예(근비대 1주차): `30kg×4 · 35kg×3 · 40kg×6+ · 30kg×8 · 30kg×8 · 1주차 적응 (파워빌딩 5세트 70~82.5%)`
- 메인 카드 각 줄에는 역할 태그 `예열` · `탑 · 6+` · `백오프` / 디로딩 주는 `디로딩`, 3세트에는 오렌지 배지 `6+ · AMRAP` + `+회` 단위.
- `2회차 보조` 규칙(같은 주 같은 부위 재방문, 아래 표)은 근비대 모드에도 똑같이 적용된다.
- 보조 1·2·3 슬롯은 모드와 무관하게 기존 3세트 구조 그대로다. (어깨 루틴만 예외 — 아래 어깨 3블록 규칙)
- **어깨 루틴 3블록 자유 순서 (2026-12-30)**: `focus: "어깨"` 루틴은 후면(`rear`)·측면(`side`)·전면(`front`) 3블록이다. 후면·측면은 5/3/1 미적용 고볼륨 기본 `10~12회+ · RIR 2`(기본 3세트 × 12회) 종목을 개수 제한 없이 고른다 — 후면 `리버스 펙덱 플라이`·`케이블 리버스 플라이`·`케이블 페이스 풀`·`시티드 벤트오버 덤벨 레이즈`, 측면 `사레레 머신`·`덤벨 사레레`·`케이블 사레레`·`케이블 업라이트 로우`. 전면 블록에는 대표운동 메인 카드(기존 5/3/1 3세트·파워빌딩 5세트·한쪽 원판·AMRAP 로직 그대로)와 추가 종목 `시티드 스미스 숄더`·`덤벨 숄더 프레스`가 들어간다. `숄더 프레스 머신`은 선택 목록에서 제외(과거 기록 조회는 유지). 완료 저장 시 메인 `sets`·`detail` + 추가 종목은 블록 순서대로 `workouts[].assists = [{ part: "어깨", name, sets: [{weight,reps,rir,rirLabel}] }]`에 들어가고 `assistLogs['어깨:종목']`에도 저장된다. 임시저장 `fitness_wz_progress` v7의 `shoulder: { order, items }` · 블록 순서는 `fitness_wz_shoulder_order:<닉네임>`.
- **웜업 자유 지정 + 세트별 무게·횟수·RIR (2026-12-30)**: 루틴 맨 위 웜업은 강제 채움 없이 빈 슬롯으로 시작하고 피커(`#wz-warmup-pick-modal`, 부위별 `추천` 배지 유지)에서 사용자가 직접 고른다(하체만 `웜업 1`·`웜업 2` 두 슬롯, 어깨 3블록은 접히는 웜업 참고 1줄 유지). 고른 웜업은 무게(kg)×횟수(회) 세트(기본 2세트 × 15회 · `+ 세트 추가` 최대 6세트 · `[완료]` → RIR 팝업, 건너뛰기 가능)이고, 완료 세트가 있는 웜업만 완료 저장 시 `workouts[].warmups = [{ part, name, sets: [{weight,reps,rir,rirLabel}], summary: "10kg×15 ×2 · RIR 4+", done: true }]`로 들어간다(첫 웜업은 `workouts[].warmup = {part,name,done}`에도 미러 · 예전 `{part,name,done}` 형식과 호환). 임시저장 `fitness_wz_progress` v7의 `warmups[i].sets`에 담기고, 예전 체크박스만 있던 v7 웜업은 기본 2세트 × 15회로 변환해 읽는다.
- **덤벨 종목은 한쪽 아령 무게 기준 (2026-12-30)**: `PART_ROUTINES`·`ASSIST_ALIASES`에 없거나 직접 입력한 종목도 이름에 `덤벨`이 들어가면(`바벨`·`스미스`·`머신` 제외) 무게 기준은 `한쪽 아령 무게`다(`routineUnitForName` → `한 손`). 보조·웜업 카드에 `.wzs-unit-badge` 배지와 `한쪽 아령 무게로 적어요 ·` 안내가 붙는다. 숫자 계산·저장은 입력한 한쪽 숫자 그대로다.
- **체스트 프레스 머신은 한쪽 원판 기준 (2026-12-31)**: 플레이트 로드 머신 `체스트 프레스 머신`(별칭 `체스트프레스 머신`·`체스트프레스`, 보조 `assistLogs["가슴:체스트프레스 머신"]`)의 무게는 기계에 꽂은 **한쪽 원판 무게**를 그대로 적는다. 바 20kg 차감·총중량 환산은 없다(원판 종목 `isPlateExercise`와 별개 · 화면 표시 전용 `isPlateSideName` · 배지 `한쪽 원판 무게`).
- **5kg 단위 통일 + 보유 덤벨 배열 스냅 (2026-12-31)**: 포스코퓨처엠 세종 기술연구소 실제 기구 기준(무게판·덤벨 실측 사진). `isFiveKgUnitExercise(name)` — 케이블(푸쉬다운·페이스 풀·플라이·리어 델트·컬·익스텐션) · 랫풀다운/풀다운 · 펙덱/팩덱 · 레그 컬 · 익스텐션 · 레그 프레스(시티드/머신) · 로우 · 사레레 머신 · 체스트 프레스 머신은 덤벨 포함 종목을 빼고 무게와 무관하게 항상 5kg 단위(최소 5kg)로 반올림·추천한다(`assistStepKg` · `roundNonPlateWeight` 메인 5/3/1·파워빌딩 · `routineRefWeight` · `rirRecommend`). `로우 머신`은 플레이트 로디드 머신 `한쪽 원판` 기준(바 20kg 차감 없음 · 5kg 단위 · 배지 `한쪽 원판 무게`). 덤벨은 `GYM_DUMBBELL_KGS = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 26]` 배열에 스냅(12.5→12 또는 14 · 15.1→14 또는 16 · 22→20 또는 26).
- **헬스장 사이트 프리셋·기구 썸네일·초기 설정 온보딩 (2026-12-31 2차 `20261231-1255`)**: `DATA.gymSite` — `sejong`(세종 기본: 5kg 단위 · `GYM_DUMBBELL_KGS` · 기구 썸네일 ON) / `pohang` · `gwangyang`(추후 실측 반영 예정: 2.5kg 스텝 · 1kg 정수 덤벨 · 썸네일 OFF) · `localStorage` `fitness_gym_site_<user>` 동기화. `GYM_PROFILES`·`gymProfile()`·`machineIconFor(name)`(`assets/machines/*.png` 15종 · `클로즈그립 벤치`→`smith-machine.png`·`한쪽 원판` unit · `사레레 머신`→`lateral-raise-machine.png`). `클로즈그립 벤치`는 스미스 머신 `한쪽 원판 무게` 배지(바 20kg 차감 로직은 `isPlateExercise` 그대로). 대표운동이 비어 있는 유저는 로그인 후 `초기 설정` 온보딩 시트(사이트 + 가슴·등·하체·어깨 전면/측면/후면·삼두·이두) → `program.lifts` · `program.shoulderPicks` · `onboarding{done}` 저장. 기존 6부위 대표운동이 있는 유저는 뜨지 않는다.
- **운동 탭 히어로 헬스장 사이트 바로 선택 (2026-12-31 3차 `20261231-1332`)**: `운동` 탭 `오늘 루틴` 줄 아래 `헬스장` 3버튼 세그먼트(`data-action="hero-set-gym-site"`)에서도 `setGymSite()`로 같은 `DATA.gymSite`를 바꾼다(내 공간 메뉴·온보딩과 동일 저장).
- **메인 카드 종목명 큰 제목 + 레그프레스 계열 핀스택 + 피커 겹침 수정 + 카탈로그 정리 (2026-12-31 9차 보강 `20261231-1705`)**: 메인 카드 헤더는 `ico name name plat / ico role week week / ico sub sub sub` 그리드 — `.wzs-main-name`(23px)에 실제 종목명, `.wzs-role`(`메인` 주황 칩)·`.wzs-week`(10.5px 칩), `.wzs-main-sub`는 `종목명 · 파워리프팅 (5/3/1)`/`파워빌딩 (근비대)`. 파워빌딩 탑 세트는 `탑` 칩 + `6+ · AMRAP` 배지(중복 제거). `isPlateExercise`에서 `레그프레스` 제외 → 레그 프레스·싱글 레그 프레스·레그프레스 카프 레이즈는 핀스택 5kg 단위(`isFiveKgUnitExercise`) · 한쪽 원판 배지/안내 없음. 미디어 `2611-lever-horizontal-one-leg-press.gif`(수평 핀스택 · 레그 프레스/가벼운 레그 프레스/싱글 레그 프레스/원레그 레그프레스) · `1385-lever-seated-squat-calf-raise-on-leg-press-machine.gif`(레그프레스 카프 레이즈) · `wm:leg-press`/`wm:leg-press-calf-raise` 제거. `.wzap-card > *, .wzap-list > *, .wzap-custom > * { flex: 0 0 auto; }`(피커 겹침 수정). `ASSIST_CATALOG['하체']`에서 케이블 글루트 킥백·덤벨 RDL·루마니안 데드리프트, `WZ_WARMUP_CATALOG['하체']`에서 가벼운 덤벨 RDL 제거(과거 기록·별칭·GIF/MEDIA 매핑 유지).
- **운동 시작 가드 팝업(메인 운동·PR) + RIR 안내 (2026-12-31 9차 `20261231-1705`)**: 루틴 `▶ 루틴 시작`을 누를 때 그 부위 메인 운동이 없으면 `{부위} 메인 운동 설정`(Case A), 메인 운동이 있는데 유효 PR이 0×0이면 `{부위} PR 입력`(Case B) 바텀시트(`type: 'start-pr'` · `startPrNeedsGuard(partKey, liftId)` · `openStartPrGuard` · `startPrSheetHTML` · `handleStartPrSubmit` · `startPrLater`). 안내 `1RM이 아니어도 돼요 · 평소 본세트 무게 × 횟수를 적으면 가상 1RM(e1RM)으로 자동 계산·저장돼요` · placeholder `예: 60` / `예: 8` · 실시간 `가상 1RM(e1RM) 약 XXkg`(`e1rmFromWeightReps` = 무게 × (1 + 횟수 ÷ 30) · TM = e1RM × 90%) · 원판 종목은 `한쪽 원판` 행 + `한쪽 원판 종목 · 바벨·스미스 총 무게(바 20kg 포함) 기준으로 적어요`, 덤벨은 `한쪽 아령 무게 기준`. `저장하고 시작` → `program.lifts[부위]`의 `pr = {weight, reps, manual:true, date}` · `pushLiftHistory` · `tmAdj=null` · 어깨는 `shoulderPicks.front` 저장 후 `persistUser()` → `openPartRoutine`으로 그 루틴을 바로 열어 `wzEnsureSets`가 새 PR로 메인 세트 무게를 채운다. `나중에 하기`는 저장 없이 진입. PR이 이미 있는 부위(도협 전체 등)·이어하기·읽기 전용 열람은 팝업 없음. 앱 열 때 온보딩(`maybeShowOnboarding`)은 종전 6부위 미설정 기준 그대로.
  RIR 안내: RIR 선택 팝업(메인·웜업·보조·어깨) 맨 위 1줄 `RIR = 정해진 횟수를 끝내고 몇 회 더 들 수 있나? (예: 5회 하고 2번 더 가능 → RIR 2)`(`RIR_GUIDE_LINE` · `.wzs-rir-guide`). `?` 도움말 시트 `RIR 가이드` — 핵심 1줄 `루틴이 횟수는 제시해 주지만, 내 무게는 RIR로 직접 찾아가는 거예요.` → 예시 → `↓` 3갈래(`5회 하고 5번 이상 더 들 수 있음` → 무게·RIR 세팅 상향 필요 / `5회 하고 1~2번 더 들 수 있음 (목표 RIR)` → 현재 무게 유지 / `5회를 못 들거나, 5회만 딱 됨 (RIR 0)` → 무게 낮추기) → `RIR 0~4` 표(`#rir-help` · `.rir-flow` · `.rir-case.up/stay/down` · `.rir-tbl`).
- **RIR 자동 조정 멱등성 수정 (2026-12-31 `20261231-2103`)**: 메인·보조·어깨 3블록 RIR 선택(`wzRirPick`·`wzAssistRirPick`·`wzShRirPick`)이 같은 세트를 반복 탭할 때 현재 화면의 자동 조정된 `weight`를 다시 기준으로 삼아 누적 증량/감량되던 버그를 고쳤다. 세트마다 `baseWeight`(원래 계획 무게 · 사용자가 무게 입력칸을 손으로 고치면 그 세트만 새 값으로 갱신)를 보존하고 `rirAdjustedBy`(어느 세트의 RIR이 바꿨는지)를 기록한다. `wzRirContext.currentWeights`는 `wzRirBaseWeight(row)`(baseWeight 없으면 weight 폴백)를 넘기고, `wzRirPick`·`wzAssistRirPick`·`wzShRirPick`은 새 판정 적용 시 rirAdjustedBy===si 인데 새 적용 목록에 없는 세트를 `baseWeight`로 원복한다 → `RIR 5+` 5회 연속 탭 = 1회 탭과 동일, `RIR 2`(유지) 재선택 시 원복. 임시저장 v7에 `baseWeight`·`rirAdjustedBy`를 함께 저장·복구(없는 옛 저장분은 weight 폴백).
- **운동 중 `운동 취소` 버튼 + 확인 모달 (2026-12-31 `20261231-2130`)**: 루틴 진행 화면 하단 `wzFootHTML(canEdit)` = 위 `[✓ 운동 끝내기]`(`wz-finish-open`), 아래 작은 빨간 텍스트 `운동 취소`(`#wz-cancel-btn` · `wz-cancel-open` · 읽기 전용에서는 미렌더). 탭 → 확인 모달 `#wz-cancel-modal`(제목 `운동을 취소할까요?` · 안내 `진행 중인 세트 기록과 타이머가 사라지며, 저장되지 않아요.` · `계속 운동하기` `wz-cancel-close` / 빨간 `운동 취소` `wz-cancel-confirm`). `wzCancelConfirm()`은 `wzClearProgress(st)`로 진행 중 임시저장만 삭제하고 `closeSheet()`(타이머 중지·운동 페이지 닫기) → `activeTab='workout'` → `render()` → `toast('운동을 취소했어요')`. 완료 기록 `workouts`·`assistLogs`·PR은 유지, 히어로는 `루틴 시작` 상태로 돌아간다. 헤더 `초기화`는 타이머만 `00:00`(`wzResetProgress`).
- **운동 선택 피커 시트 확대 + 카드 헤더 썸네일 확대 + 무게 기준 배지 주황 강조 (2026-12-31 8차 `20261231-1610`)**: `.wzap-card`(보조·웜업·어깨 종목 선택 바텀시트) `min-height: 62vh; min-height: 62dvh; max-height: 82vh; max-height: 82dvh; overflow-y: auto` · 피커 썸네일 `.mach-ico.sm` 68px(행 `.wzap-ex` min-height 76px · padding 10/12px · 제목 15px · 기록 줄 11.5px) · 카드 헤더 `.mach-ico` 72px(≤380px 64px) · `.mach-ico.lg` 84px(≤380px 76px) · 온보딩 44px · 루틴 32px · `.med-sr` contain+`#0E1626`·`.med-wm` contain 그대로. 무게 기준 배지 `.wzs-unit-badge` 는 `background: var(--accent); color: var(--on-accent); font-size: 13px; font-weight: 900; padding: 4px 11px;` (메인 `.wzs-plate` 와 동일) — 보조 카드 헤더 `.wzs-head.wzs-2row` 윗줄 오른쪽에 배치, 추천 줄 `.wzs-assist-rec` 의 배지 제거.
- **운동 동작 흰 배경 3D 영상(WebMateHQ) 주력 전환 + SportsReflector 잘림 수정 (2026-12-31 7차 `20261231-1550`)**: `EXERCISE_MEDIA` 우선순위를 **WM(`'wm:<id>'` WebMateHQ CC0 540×540 흰 배경) 1순위 → SR(`'sr:<slug>'` SportsReflector CC BY 4.0 360×640) 2순위 → 기존 `assets/gifs/*.gif` 유지**로 변경 — WM 65종목(영상 61개) · SR 3종목(원암 케이블 사레레·케이블 플라이 (위에서 아래)·케이블 글루트 킥백) · GIF 15종목, `assets/videos/` 128파일 3.7MB(`wm-*.mp4` 61 · `wm-*.jpg` 61 · `sr-*.mp4` 3 · `sr-*.jpg` 3, `MEDIA_VER` = `20261231-1550`). `.med-sr` 는 `object-fit: contain` + 박스 배경 `#0E1626` (cover/center 45% 제거 — 세로 영상 머리·발 잘림 없음), `.med-wm`·`.med-gif` 는 `contain`. 큰 미리보기 SR 220×391(≤380px 190×338 · `.exgif-big.med-sr` 배경 `#0E1626`) 그대로. 출처 `3D Exercise Animations by SportsReflector (sportsreflector.com) -- CC BY 4.0` 3곳·`© Gym visual` GIF 출처 그대로.
- **운동 동작 3D MP4 교체 — SportsReflector 주력 + WebMateHQ 보완 (2026-12-31 6차 `20261231-1520`)**: 동작 미디어는 `EXERCISE_MEDIA`(GIF 슬러그 → `'sr:<slug>'` SportsReflector CC BY 4.0 1순위 / `'wm:<id>'` WebMateHQ CC0 2순위, 없는 슬러그는 기존 `assets/gifs/*.gif` 유지) — SR 50종목(영상 46개 · 360×640 `libx264 -crf 28 +faststart -an` 경량화) · WM 17종목(540×540) · GIF 16종목, `assets/videos/` 126파일 5.7MB. `exerciseMediaFor(name)` → `{ src, mp4, poster, video, fit, credit }` (모든 URL `?v=MEDIA_VER` = `20261231-1520`). 카드 헤더(64/52px)와 큰 미리보기만 `<video autoplay muted loop playsinline webkit-playsinline preload="auto">`, 피커·온보딩·루틴 목록은 정지 포스터 `<img>`. SR 은 `object-fit: cover; object-position: center 45%`, WM·GIF 는 `contain`. 출처 `3D Exercise Animations by SportsReflector (sportsreflector.com) -- CC BY 4.0` 를 큰 미리보기·도움말 시트·내 공간 하단에 표기(WM 은 CC0 로 표기 없음).
- **운동 동작 GIF 프레임 리타이밍 + 썸네일 확대 (2026-12-31 5차 `20261231-1434`)**: `assets/gifs/*.gif` 83종의 1초 멈춤(1000ms 끝점 2곳)을 제거 — 끝점 `220ms` · 이동 `140ms` 로 통일(1왕복 약 1.84초). 픽셀·팔레트·disposal 무변경, 18프레임 1종에 `loop=0` 추가. 썸네일 `64px`(메인) · `52px`(보조·웜업·어깨 카드 헤더) · `44px`(피커·온보딩) 로 확대, GIF URL에 `?v=GIF_VER`(`20261231-1434`) 캐시 버스터.
- **전 종목 운동 동작 GIF 교체 + 케이블 플라이 명칭 개편 (2026-12-31 4차 `20261231-1405`)**: 모든 종목 썸네일이 `assets/gifs/*.gif` 83종(`EXERCISE_GIFS` · `exerciseGifFor` · `machineIconHTML`)으로 바뀌었다 — 세종·포항·광양 공통(사이트와 무관), 카드 헤더 GIF 탭 → 220px 큰 미리보기(`#wz-ex-gif-preview`) + `© Gym visual (https://gymvisual.com/)` 출처(도움말·내 공간 하단에도 표기). `케이블 플라이 (하이)→(위에서 아래)` · `(미드)→(중간)` · `(로우)→(밑에서 위)` 표시명 변경, `ASSIST_ALIASES`에 옛 이름 별칭을 남겨 과거 `assistLogs['가슴:케이블 플라이 (하이)']` 등 기록·추천·5kg 판정 호환. `assets/machines/*.png` 15종은 미참조(삭제 안 함).
- **PR 직접 수정 (2026-12-30)**: PR 탭 타일의 `수정`(`data-action="edit-pr"`) → `PR 직접 수정` 시트에서 무게(kg)·횟수(회)를 직접 입력한다(본인 인증 상태 `!viewingUser`에서만 버튼 표시·`guardEdit()` 차단, 읽기 전용 열람에서는 미렌더). 원판 종목은 기존 정의대로 **바 20kg 포함 총중량**으로 적고 시트가 한쪽 원판 무게를 함께 보여준다. 저장 시 `program.lifts[].pr = { weight, reps, manual: true, date: "YYYY-MM-DD", updatedAt }` · `history`의 오늘 날짜 포인트 반영/갱신 · `tmAdj = null` → e1RM(무게×(1+횟수/30))·TM(×0.90)·5/3/1·파워빌딩 목표가 즉시 재계산된다. `manual: true` PR은 수정일 이후 운동 기록의 최고 e1RM이 더 높을 때만 자동 기록으로 덮어쓴다(그 전까지는 직접 고친 값 우선).

- 무게 변환: **원판 종목**은 `(TM×비율 − 바 20kg) ÷ 2`를 **한쪽 원판 5kg 단위, 최소 5kg**으로 반올림하고 `한쪽 n kg` 목표로 표시·기록한다. **비원판 종목**은 총중량을 2.5kg 단위(최소 2.5kg)로 반올림한다.
- 목표 문구 예: `10kg×5 · 15kg×5 · 20kg×5 · 1주차 5s (5/3/1 65~85%)`
- **같은 주(월~일) 같은 부위 2회차 이상 자동 '2회차 보조' 세트**: 해당 주에서 그 운동보다 **앞선**(날짜 오름차순 → 같은 날 배열 순서) 같은 그룹의 운동이 이미 1건 이상 있으면, 메인 5/3/1 대신 TM 기준 경량 3세트를 자동 목표로 쓴다. 같은 그룹 판정은 제목·부위·종목명으로 `lifts`에서 찾은 대표운동 `id` 우선, 없으면 `focus`가 같으면 같은 그룹이다. **유산소는 제외.**
  
  | 주차 | 2회차 보조 세트 (TM 기준) |
  |---|---|
  | 1주차 | 60/65/70% × 8~10회 (RIR 2~3) |
  | 2주차 | 60/65/70% × 8~10회 (RIR 2~3) |
  | 3주차 | 50/55/60% × 8회 (피크 주 경량) |
  | 4주차 | 40/45/50% × 5회 (회복) |
  
  각주 예: `1주차 2회차 보조 (5/3/1 TM 60~70% · RIR 2~3)`
- 자동 목표는 그 운동의 `plan`이 **비어 있거나 세트 라인이 없을 때**(각주만 있을 때)만 적용된다. `plan`에 세트를 직접 적으면 그 값을 그대로 쓴다.

#### 대표운동 PR 추가 시

- 새 항목: `{ "id": "lift-...", "name": "...", "muscle": "...", "pr": {"weight": 총중량, "reps": 횟수}, "history": [{"date": "YYYY-MM-DD", "weight": 총중량, "reps": 횟수}], "createdAt": ISO }`
- `program.lifts`는 배열 전체 교체이므로 updateMask를 `data.program.lifts`로 두고 **기존 lifts + 새 항목 전체**를 보낸다.

---

### 3.4 인바디·체성분 — `data.inbody`

```json
{
  "source": "인바디 핏플러스 그래프 · 2026.03.09 ~ 2026.11.18",
  "standardWeightKg": 78.0,
  "latest": { "date": "2026-12-24", "weightKg": 82.9, "skeletalMuscleKg": 39.2, "bodyFatPct": 17.8 },
  "history": [
    { "id": "ib-20261224", "date": "2026-12-24", "time": "07:09", "weightKg": 82.9, "skeletalMuscleKg": 39.2, "bodyFatPct": 17.8, "note": "07:09 인바디 실측" }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `history[]` | `{ id, date, time?, weightKg, skeletalMuscleKg, bodyFatPct, score?, inbodyScore?, note, updatedAt? }` — **날짜당 1건**이다. `id`는 `ib-YYYYMMDD`. `weightKg`는 필수, 골격근량·체지방률은 미측정이면 `null` 또는 생략. `score`(또는 `inbodyScore`)는 인바디 점수 0~100 정수(선택, 저장·보존만 하고 요약 배지에는 쓰지 않는다). **FitScore는 앱 UI에서 완전히 제거됐다** — 앱은 `fitScore`를 읽거나 쓰거나 표시하지 않으며, 기존 DB에 남아 있는 `fitScore` 필드는 지우지 말고 그대로 보존한다(앱의 수정 저장도 건드리지 않는다). 체성분 요약 헤더 배지는 점수·티어 대신 3구간 막대(체중·골격근량·체지방률)의 구간과 막대 위치(%)로 판별한 7가지 대표 체형(`💪 D자 강인형`·`🔥 D자 벌크형`·`✨ I자 탄탄형`·`⚖️ I자 표준형`·`📉 C자 마른비만형`·`🎯 C자 감량형`·`🪶 저체중 슬림형`) 중 하나를 표시하고, 배지를 탭하거나 `title`로 체중·골격근량·체지방률 구간과 판별 기준을 보여준다. `note` 자유. 앱은 새 기록을 날짜로 찾아 같은 날짜가 있으면 그 항목을 갱신하고, 없으면 추가한다. 기록을 고칠 때 기존 항목의 `time`·`note`·`score`·`inbodyScore`·`fitScore`는 지우지 말고 그대로 둔다. |
| `time` | 측정 시각 24시간 `HH:MM` (예 `"07:09"`, `"19:46"`). 체성분 탭의 시간대 순환 토글(`☀️/🌙 전체` → `☀️ 아침만` → `🌙 저녁만` → 전체)이 이 값으로 분류한다: `04:00~11:59` 아침(공복·주황/☀️), `12:00~23:59` 및 `00:00~03:59` 저녁(밤·파랑/🌙). 값이 없으면 `note` 앞부분의 `HH:MM`(예 `"19:46 인바디 실측..."`)을 대신 읽는다. 둘 다 없으면 `전체`에만 나오고 아침/저녁 필터에서는 빠진다. 체성분 탭 카드 순서는 `체성분 요약` → `오늘 에너지 밸런스` → `인바디 변화 그래프` → `측정 기록`이고 **`+ 인바디 기록` 버튼은 없다**(새 인바디는 피클 채팅으로 받아 Firestore에 반영, 앱에서는 측정 기록의 ✎ 수정·✕ 삭제만). `인바디 변화 그래프`는 `체중(하늘)·골격근(라임)·체지방률(보라)` 3지표 통합 레인으로, **현재 시간대 필터 기록 중 유효한 값이 1건 이상 있는 지표 레인만 동적으로 그린다**(체중만 기록한 사용자는 체중 1단). 레인 높이 90px, X축 아래 날짜 라벨(`12.24`) 표시. Y축은 모든 레인에서 실제 측정값 `min~max`만 기준으로 계산하고(여백 20%, 최소 스팬 체중 0.8kg·골격근 0.5kg·체지방률 0.8%p), 목표 체중이 데이터 범위보다 낮으면 Y축을 늘리지 않고 레인 바닥 참고선(`목표 78.0`)으로 고정한다. 가로 스크롤로 보이는 구간이 바뀌면 **뷰포트에 보이는 기록(양옆 1개 여유)의 min~max로 각 레인 Y축을 실시간 재계산**한다(`한눈에` 압축 모드에서는 전체 기록 기준). 차트는 **짧은 탭 = 가장 가까운 날짜 기록 선택(세로 가이드선·말풍선·상단 선택 요약 바 갱신), 좌우 스와이프 = 가로 스크롤(이전 기록 탐색)**이며, 데스크톱 마우스 드래그는 선택 스크럽이다. |
| `latest` | 가장 최근 기록과 같은 값(표시용 미러). `history`에서 날짜가 가장 늦은 항목을 쓴다. |
| `standardWeightKg` | 체중 차트 기준선 fallback(kg). `profile.targetWeightKg`가 있으면 그 값이 우선. |
| `source` | 표시용 출처 문구(선택). |

- updateMask: `data.inbody.history` (그리고 `data.inbody.latest`를 갱신했다면 함께).
- 새 기록에는 측정 시각 `"time": "HH:MM"`을 함께 적는다(예: 아침 공복 `"07:09"`, 저녁 `"19:46"`). `note` 맨 앞에 시각을 적어 둔 기존 기록(`"19:46 인바디 실측..."`)은 앱이 `time` 없이도 읽지만, `time`이 있으면 그 값이 우선한다.
- 예: 체중만 잰 날 `{ "id": "ib-20261223", "date": "2026-12-23", "time": "19:46", "weightKg": 83.4, "skeletalMuscleKg": null, "bodyFatPct": null, "note": "체중 기록" }`

---

### 3.5 목표·프로필 — `data.goals`, `data.profile`

`goals`는 구형 필드와 스마트 목표 필드가 **짝으로 미러링**된다. 둘 중 하나만 바꾸면 앱이 읽을 때 구형 필드를 우선하므로, **목표를 바꿀 때는 둘 다 같은 값으로** 맞춘다.

| 의미 | 구형/공통 필드 | 스마트 목표 필드 |
|---|---|---|
| 하루 섭취 kcal | `calories` | `dailyKcal` |
| 탄수화물(g) | `carbs` | `carbsG` |
| 단백질(g) | `protein` | `proteinG` |
| 지방(g) | `fat` | `fatG` |
| 당류 상한(g) | `sugarLimit` (+ `sugarLimitNote`) | — |
| 목표 체중(kg) | `targetWeightKg` (goals·profile 양쪽) | `goals.targetWeightKg` |
| 목표일 | `targetDate` (goals·profile) | `goals.targetDate` |
| 주간 목표 감량(kg/주) | `targetWeeklyKg` (감량이면 음수, 예 `-0.59`) | `goals.targetWeeklyKg` |
| 키(cm) | `heightCm` | `goals.heightCm` |
| 성별 | `profile.sex` | `goals.sex` (`male`/`female`) |
| 활동 수준 (운동 제외 평소 움직임) | `profile.activityLevel` | `goals.activityLevel` (`low` ×1.2 / `medium` ×1.35 / `high` ×1.5) |
| 목표 유형 | — | `goals.goalType` (`loss`/`maintain`/`gain`) |
| 탄단지 비율 | `profile.macroRatio` (`5:2:3` 등 / `weight` / 커스텀 비) | `profile.macroPreset` (`5:2:3`·`5:2.5:2.5`·`5:3:2`·`4:3:3`·`weight`·`custom`) · `profile.macroMode` (`pct`/`weight`) · `profile.carbsPct`·`proteinPct`·`fatPct` (goals에도 미러링) |
| 계산값 | `profile.baseTdee`(TDEE), `profile.target*` | `goals.baseTdee`, `goals.bmr`, `goals.exerciseKcal`, `goals.goalConfigured`, `goals.goalUpdatedAt` |

- 기본값(아직 아무것도 없을 때): `calories 2000`, `carbs 250`, `protein 120`, `fat 60`, `sugarLimit 50`.
- 앱의 스마트 목표 계산: Mifflin-St Jeor BMR × 활동계수(**운동 제외 평소 움직임(NEAT) 기준** `low` ×1.2(좌식) · `medium` ×1.35(출퇴근·걷기) · `high` ×1.5(서서·많이 움직임)) → 일상 TDEE(`baseTdee`) → 목표 속도에 맞춘 하루 kcal(`baseTdee + 운동 권장 exKcal + 감량 적자`)·탄단지·운동 권장량. 활동계수에 운동이 포함되지 않으므로 에너지 밸런스의 `baseTdee + 완료 운동 burnedKcal` 합과 중복되지 않는다.
- 목표 시트의 탄단지 비율: 기본 **`5:2:3` (탄 50% · 단 20% · 지 30%)** — kcal 기준 `탄=round(kcal×%/100÷4)` · `단=round(kcal×%/100÷4)` · `지=round(kcal×%/100÷9)`. 프리셋 칩 `5:2.5:2.5` · `5:3:2` · `4:3:3` · `체중 기준`(단백질 체중×1.8g(증량 2.0g) · 지방 체중×0.8g · 나머지 탄수화물) · `직접 입력 %`(탄·단·지 % 합이 100%가 아니면 100% 기준으로 비례 보정)을 고르면 하루 탄단지 g이 실시간 재계산되고, 저장 시 `profile.macroRatio`·`macroPreset`·`macroMode`·`carbsPct/proteinPct/fatPct`와 `goals.carbs/protein/fat`이 함께 저장된다.
- 목표 시트의 감량 속도: 주당 `0.5% (천천히)` · `0.7% (권장)` · `1.0% (빠르게)` 프리셋 칩 또는 직접 `%/주` 입력 → `weeklyKg = -(현재체중 × %/100)`, `days = round((현재-목표) / |weeklyKg| × 7)`로 목표일을 다시 계산한다. 목표일을 직접 바꾸면 주당 kg과 `%/주`가 역산돼 표시되고, `%/주`에 따라 근손실 위험 배지가 바뀐다(≤0.7 🟢 안정적 · ≤1.0 🟡 적정 상한 · ≤1.5 🟠 근손실 주의 · >1.5 🔴 고위험(비권장)).
- `goals.goalConfigured`가 없어도 `profile.targetWeightKg`와 `profile.targetDate`가 있으면 설정된 것으로 본다.
- `profile.goalStartDate`(선택, `YYYY-MM-DD`): 체중 감량 목표 여정의 최초 시작일 — 감량기를 새로 시작할 때(또는 목표 수정 시트의 '오늘부터 새 여정으로'를 체크할 때)만 앱이 저장하고, 칼로리·탄단지·감량 속도·목표일 등 세부 계획만 수정하면 이 날짜를 유지한다(요약 탭 '목표 체중 여정' 차트의 시작 앵커 = 그 날 이상 첫 기록, 없으면 직전 가장 가까운 기록이며, 없을 때만 기존처럼 목표 페이스선에 가장 가까운 기록을 추정).
- `profile.tdeeStartDate`(선택, `YYYY-MM-DD`): 적응형 실측 TDEE 계산의 기준일 — 있으면 이 날 이전의 식단·운동·체중 기록을 모두 제외하고 계산한다(초기 수분 감량 구간을 빼고 싶을 때만 쓰는 선택 필드. 없으면 가장 이른 식단 기록부터 전체 사용 — 도협 계정은 2026-12-27 값 제거 후 `12-21`부터 전체 사용). 7~13일 차(`early`)는 기본 추정 `baseTdee + 평균 운동`의 ±600 kcal 안으로, 14일 차 이상(`stable`)은 1,400~4,800 kcal로 클램프한다.
- 적응형 실측 TDEE의 1kg 에너지 환산 계수(`kcalPerKg`)는 **NIH Kevin Hall 체중 변화 모델**(Hall et al., The Lancet 2011;378:826–837) 기반으로 기록 경과일(`spanDays` = 첫 식단 기록일~창 끝일 포함 일수)에 따라 바뀐다: `1~10일 3,200` / `11~20일 5,200` / `21~34일 7,000→7,700 선형 보간` / `35일 이상 7,700 kcal/kg`. 초기 1~2주는 글리코겐·수분이 먼저 빠져 1kg 변화가 지방 7,700 kcal 전체가 아니므로 낮춰 잡는다. `computeAdaptiveTdee` 결과에 `spanDays`·`kcalPerKg`가 포함되고, 체성분 카드·목표 설정 모달의 실측 TDEE 아래에 모델 보조 줄(`초기 수분 감안(NIH 모델) · 최근 7~14일 기반`)과 작은 출처 줄(`Hall et al., The Lancet 2011 · NIH 체중 변화 모델`, 상수 `ADAPTIVE_TDEE_REF`)이 표시된다.
- 에너지 밸런스(앱 표시): **총 소비 = `profile.baseTdee` + 그날 `status: "done"` 운동의 `burnedKcal` 합** (`planned` 제외).
  - **오늘(진행 중)**: 유효 섭취 = `max(그날 식단 kcal 합, goals.calories)` · **순 밸런스 = 유효 섭취 − 총 소비** (목표 이하로 먹는 동안은 목표 kcal 기준, 목표 초과 시 실제 섭취 반영). 카드에 `목표 섭취 기준 · 운동 반영` / `목표 초과 반영` 서브 문구.
  - **과거 확정 날짜**: 실제 식단 kcal 합 − 총 소비(기록 있는 날만).
  - **이번 주(일~토) 누적 적자**: 과거 확정 날짜 + 오늘 유효 섭취 기준 합산(미래 날짜·예정 운동 제외).
  - 예상 주간 변화 = 순 밸런스 × 7 ÷ 7,700. 식단 탭 목표·남은 섭취량에는 운동 소모를 더하지 않는다(`goals.calories` 기준).
- updateMask 예: `data.goals.calories`, `data.goals.dailyKcal`, … (바꾼 필드만 나열)

`profile` 예:

```json
{ "name": "{닉네임}", "weightKg": 70, "heightCm": 175, "baseTdee": 2400, "targetWeightKg": 68, "targetWeeklyKg": -0.4, "targetDate": "2027-03-31", "sex": "male", "activityLevel": "medium" }
```

---

### 3.6 프리셋 — `data.presets[]` (선택)

```json
[ { "id": "p-chicken-100", "name": "닭가슴살 100g", "kcal": 110, "carbs": 1, "protein": 23, "fat": 1.5, "sugar": 0 } ]
```

앱의 원터치 추가용 템플릿이다. AI가 식단을 넣을 때는 프리셋에 없어도 `meals`에 직접 항목을 추가하면 된다.

---

## 4. 자주 나는 오류

| 증상 | 원인 / 해결 |
|---|---|
| `409 FAILED_PRECONDITION` | `currentDocument.updateTime`이 오래됨. 다시 GET해 최신 `updateTime`으로 재시도. |
| `404 NOT_FOUND` | 문서 `fitness_users/{닉네임}`이 없음. 앱에서 `?user={닉네임}`으로 먼저 공간을 만들었는지, 닉네임 정규화(공백→`-` 등)가 맞는지 확인. |
| `400` 필드 경로 오류 | 날짜 키를 백틱 없이 쓴 경우. ``data.days.`2026-12-23`.meals``처럼 백틱 사용. |
| 같은 날 다른 식단·운동이 사라짐 | 배열 전체 교체 특성을 무시하고 새 항목만 보냄. GET에서 읽은 배열 전체를 복사해 대상만 바꿔 보낼 것. |
| `400` 값 타입 오류 | 숫자에 `stringValue` 대신 `integerValue`/`doubleValue`를 써야 하는 자리, 또는 그 반대. |
| 앱 운동 칸에 오류 표시 | `detail`/`plan`이 형식 검증에 걸림. 3.2의 근력 `무게kg×횟수회`·원판 5kg 단위·유산소 `40분` 규칙 확인. |
| 다른 날짜 기록이 바뀜 | `updateMask`에 날짜가 빠지거나 `*`를 씀. 바꿀 날짜·필드만 정확히 지정. |

---

## 5. 범용 빠른 스크립트 — `scripts/fitness_quick.py`

Python 3.9+ 표준 라이브러리만 쓴다. 위 안전 규칙(GET → `documents:commit` + `updateMask` + `currentDocument.updateTime` → 재조회 검증)을 그대로 구현했고, 앱과 같은 운동 입력 형식 검증을 한다.

```bash
# 대상 사용자: --user/-u (또는 환경변수 FITNESS_USER). 서브커맨드 앞뒤 어디에나 가능.
# 생략하면 FITNESS_USER, 그것도 없으면 '도협'.

# 1) 식단 1건 추가 — 먼저 --dry-run
python3 scripts/fitness_quick.py --user {닉네임} add-meal \
  --date 2026-12-23 --meal 점심 --time 12:10 \
  --name "닭가슴살 도시락" --amount "1개" \
  --kcal 560 --carbs 62 --protein 42 --fat 14 --sugar 6 --dry-run

# 2) 예정 운동을 완료 처리(또는 완료 운동의 detail·kcal만 갱신)
python3 scripts/fitness_quick.py --user {닉네임} complete-workout \
  --date 2026-12-23 --match 유산소 --detail 40분 --kcal 370 --dry-run

# 3) 운동 1건 추가(예정/완료)
python3 scripts/fitness_quick.py --user {닉네임} add-workout \
  --date 2026-12-23 --time 21:30~22:10 --focus 유산소 \
  --title "유산소 40분 (계단 등)" --plan 40분 --status planned --dry-run

# 4) 식단 1건 삭제 — id 완전 일치 또는 name/meal/time 부분일치가 정확히 1건일 때만
python3 scripts/fitness_quick.py --user {닉네임} delete-meal \
  --date 2026-12-23 --match 아메리카노 --dry-run

# 5) 운동 1건 삭제 — id 완전 일치 또는 focus/title/time 부분일치가 정확히 1건일 때만
python3 scripts/fitness_quick.py --user {닉네임} delete-workout \
  --date 2026-12-23 --match 유산소 --dry-run
```

- `--dry-run`은 GET 조회만 하고 커밋 요청 본문·변경 결과·그날 요약을 보여 주며 **아무것도 쓰지 않는다**. 먼저 `--dry-run`으로 확인한 뒤 `--dry-run`을 빼고 실행한다.
- 스크립트가 지원하는 범위: 식단 추가(`add-meal`)·식단 삭제(`delete-meal`), 운동 추가(`add-workout`)·운동 완료 처리(`complete-workout`)·운동 삭제(`delete-workout`). 인바디·목표·PR 수정은 위 3장의 스키마를 보고 REST 커밋으로 한다(같은 updateMask·선조건 규칙).
- `--match`는 그날 운동의 `id` 또는 `focus`·`title`·`time` 일부로 찾는다. 여러 건과 일치하면 예정(`planned`) 1건을 고르거나, 더 구체적으로 지정한다.
- `delete-meal`·`delete-workout`의 `--match`는 `id` 완전 일치를 우선하고, 없으면 식단은 `name`·`meal`·`time`, 운동은 `focus`·`title`·`time` 부분일치로 후보를 찾는다. **후보가 정확히 1건일 때만 삭제**하고, 0건이거나 2건 이상이면 후보 목록을 보여 주고 종료 코드 `2`로 끝난다(예정 1건 고르기 같은 추측 삭제는 하지 않는다). 삭제 후 재조회로 배열 `-1건`·대상 `id` 없음·나머지 항목 유지·같은 날 다른 배열과 다른 날짜 유지를 검증한다.
- 종료 코드: `0` 성공, `2` 입력·매칭 오류, `3` Firestore/네트워크 오류.

---

## 6. 작업 체크리스트

- [ ] GET으로 최신 문서를 읽고 `updateTime`을 기록했다.
- [ ] 대상 문서 `fitness_users/{닉네임}`과 날짜 키가 맞다.
- [ ] 바꿀 날짜·필드만 `updateMask.fieldPaths`에 넣었다(전체 덮어쓰기·`*` 아님).
- [ ] 배열은 GET에서 읽은 전체를 복사해 대상 항목만 추가·수정·삭제했다.
- [ ] `currentDocument.updateTime` 선조건을 걸었다.
- [ ] 커밋 후 다시 GET해서 변경 항목 일치·다른 날짜 유지·다른 배열 유지를 확인했다.
- [ ] 계정 필드(`pinHash`·`pinSalt`·`userId` 등)와 다른 사용자 문서는 건드리지 않았다.
- [ ] 운동 `plan`/`detail`이 형식 규칙(근력 `무게kg×횟수회`, 원판 5kg 단위, 유산소 `40분`)을 지킨다.
