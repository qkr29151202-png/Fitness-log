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
3. 해당 공간의 4자리 PIN을 한 번 맞히면 그 기기(`localStorage`)에 영구 저장되고, 그때부터는 별도 열람 모드 없이 **바로 편집 모드**로 열린다(식단·운동·대표운동 PR·인바디 추가·수정, 루틴 위저드 세트 입력·저장). 로그아웃(`내 공간 잠그기` / `다른 사용자로 전환`) 전까지 유지된다. `?user=` 없는 기본 주소로 들어오면 마지막으로 로그인한 사용자를 이어서 연다.
4. 상단 우측 `[닉네임]` 배지(내 공간 메뉴)에서 공유 주소 복사, 목표 설정, 테마 전환, 내 공간 잠그기, 다른 사용자로 전환을 할 수 있다.
5. 관리자(도협)가 PIN으로 본인 인증한 세션에서 계정 메뉴의 `전체 사용자 보기`로 다른 사용자를 선택하면, 그 사용자의 PIN 없이 **읽기 전용**으로 열람한다. 상단에 `👁️ 열람 중 · 도협` 배지와 `내 공간으로 돌아가기` 버튼이 뜨고, 수정·저장 버튼과 입력칸은 모두 잠긴다.
6. 운동 탭 맨 위 히어로에는 **7개 부위 선택 칩(`가슴 · 하체 · 어깨 · 등 · 삼두 · 이두 · 유산소`)**이 항상 떠 있다(편집 모드, 오늘·과거 선택일). 예정 운동이 있으면 그 부위가 기본 선택되고, 없거나 다른 부위를 누르면 1탭으로 그 부위 대표운동·현재 주차 5/3/1 목표·예상 kcal가 바로 세팅된다. 예정 없이 `[▶ 루틴 시작]` → 완료하면 오늘 날짜 `workouts`에 `done` 운동(`<부위> 운동 (<대표운동명>)`, `id: uid('w')`, 현재 `HH:MM`, 부위별 예상 `burnedKcal`, Step 2 실제 세트 `detail`, `durationMin`)이 자동 생성되고 이번 주 운동 타일도 +1 된다. 이미 완료한 운동이 있어도 히어로·칩은 그대로 남아 하루에 여러 번 이어서 할 수 있다. `유산소` 칩은 예정 유산소에 연결되거나 기본 목표(감량기 `40분 · ~370 kcal` / 유지·증량 `30분 · ~250 kcal`)로 세팅되고, 히어로 안 `[✓ 유산소 완료]` 1탭으로 오늘 `done` 기록이 된다. [▶ 루틴 시작]으로 여는 루틴 트래커는 바텀시트가 아니라 **전용 풀스크린 운동 페이지**(`#workout-page`, 탭바·헤더 숨김)로 열린다. 상단 고정 헤더는 `← 나가기` · `부위 루틴` · `⏱ MM:SS` · `초기화`이고, 배경 터치·스와이프로 닫히지 않는다. 고정 5단계는 **1 웜업(2세트) → 2 메인(5/3/1 3세트, 여기서만 무게×횟수 입력 → `workout.detail`) → 3 보조 1(감량 5세트·8~10회) → 4 보조 2(5세트·10~12회) → 5 보조 3(4세트·12~15회)**이며 웜업·보조는 입력칸 없이 세트 카운터와 `✓ 세트 완료` 버튼만 쓴다(유지·증량기 6·6·5세트). 세트 간 휴식 타이머는 없고, 진행 상태(step·세트·메인 입력값·경과 시작 시각)는 이 기기(`localStorage` `fitness_wz_progress:<user>:<date>:<workoutId|부위>`)에 자동 임시저장되어 `← 나가기`·새로고침 후에도 히어로의 `▶ 루틴 이어하기` 버튼으로 이어진다. 루틴 완료 저장 또는 헤더 `초기화`를 누르면 삭제된다(본인 인증 상태에서만 저장, 관리자 타인 열람 중에는 입력칸 readonly·저장/임시저장 차단).
7. 상단 날짜를 누르면 기록이 있는 날을 표시하는 월간 달력이 열린다.

### 화면 구성 (하단 탭 5개)

| 탭 | 내용 |
|---|---|
| **요약** | 목표 설정 바(유형·목표 체중·D-day·하루 kcal) → 4겹 활동 링(칼로리·단백질·탄수화물·지방) + 당류·남은 칼로리 → 오늘 순 밸런스(적자/초과·이번 주 누적 적자) → 목표 체중 여정 그래프 |
| **식단** | 4겹 링·당류·남은 칼로리, 끼니별 아코디언(아침·점심·저녁·간식 — 탭하면 음식 목록 펼침), 음식 추가·수정·삭제(본인 PIN 잠금 해제 후 바로 편집) |
| **운동** | 맨 위 부위 1탭 선택 히어로(7칩 `가슴·하체·어깨·등·삼두·이두·유산소` → 대표운동·현재 주차 5/3/1 목표·예상 kcal 자동 세팅 → [▶ 루틴 시작] 풀스크린 5단계 루틴 트래커 — 웜업/메인/보조 1·2·3, 종목 선택·동작 이미지 없음, 메인만 무게×횟수 입력 · 유산소는 [✓ 유산소 완료] 1탭), **이번 주 운동**(운동별 수행 횟수 타일 · 클릭 없음), 보조 운동 가이드, 4주 주기화 배너, 이번 주 운동 기록(목표 vs 실제 2열). 루틴을 끝까지 마치면 연결된 예정 운동이 있으면 완료 갱신, 없으면 오늘 운동을 `done`으로 자동 생성하고 Step 2(메인) 실제 세트를 `workout.detail`에 반영 |
| **PR** | 대표운동별 PR 타일(PR·e1RM·성장 그래프), 4주 주기화(5/3/1) 가이드. PR 기록만 추적(일상·디로딩 무게는 제외) |
| **체성분** | 인바디 요약(체중·골격근량·체지방률·FitScore), 에너지 밸런스, 측정 기록, 체중 추이·목표 여정 그래프 |

### 주요 규칙 요약

- **식단**: 음식은 품목별 개별 항목으로 기록(시리얼+우유처럼 한 그릇에 섞은 건 1건 가능). 끼니는 `아침`·`점심`·`저녁`·`간식`.
- **운동**: 근력 `detail`/`plan`은 `무게kg×횟수회` 형식만(`25kg×8회 · 30kg×8회`). 바벨·스미스머신 같은 **원판 종목은 한쪽 원판 무게(한쪽 5kg 단위, 최소 5kg, 빈 바 `0kg`)**로 적고, PR·e1RM은 바 20kg을 포함한 총중량으로 관리한다. 유산소는 시간만(`40분`).
- **5/3/1**: e1RM(Epley `무게×(1+횟수/30)`) → TM `e1RM×0.90`. 1주차 65/75/85%×5, 2주차 70/80/90%×3, 3주차 75%×5·85%×3·95%×1+, 4주차 디로딩 40/50/60%×5. 같은 주 같은 부위 2회차 이상은 메인 대신 경량 '2회차 보조' 3세트가 자동 목표로 붙는다.
- **에너지 밸런스**: 총 소비 = `baseTdee` + 그날 완료(`done`) 운동의 `burnedKcal` 합.
  - **오늘(진행 중)**: 유효 섭취 = `max(실제 섭취, goals.calories)` → 순 밸런스 = 유효 섭취 − 총 소비. 목표 이하로 먹는 동안은 목표 kcal 기준 적자(카드에 `목표 섭취 기준 · 운동 반영` 표기), 목표를 넘게 먹으면 실제 섭취로 즉시 반영(`목표 초과 반영`).
  - **어제 이전 확정 날짜**: 실제 섭취 − 총 소비(기록 있는 날만).
  - **이번 주 누적 적자(일~토)**: 과거 확정 날짜 + 오늘(유효 섭취 기준) 합산, 미래 날짜·예정 운동 제외. 식단 목표에는 운동 소모를 더하지 않는다.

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
| `data.json` | 빈 예시 템플릿 |
| `manifest.json`, `icon-*.png`, `apple-touch-icon.png`, `favicon-32.png` | PWA·홈 화면 아이콘 |

---

## 개발·배포

- 소스(기본 브랜치): `main` — `index.html`을 수정한다.
- 배포: GitHub Pages(`Deploy from a branch` → `gh-pages` / root). `main`에 커밋한 뒤 두 브랜치를 함께 푸시한다.

```bash
git add -A && git commit -m "..." && git push origin main && git push origin main:gh-pages
```

- GitHub Pages HTML 캐시가 약 10분이라 수정 직후 홈 화면 앱이 구버전을 잡을 수 있다. `?v=<sha>` 같은 캐시 무효화 링크로 확인한다.
