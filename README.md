# 득근득근 (Fitness-log)

운동·식단 기록 웹앱. 정적 HTML 한 페이지(`index.html`)를 GitHub Pages로 배포하고, 기록은 **Firebase Firestore**의 사용자별 문서(`fitness_users/{닉네임}`)에 저장하는 멀티유저 앱이다. 아이폰 홈 화면에 두고 쓰는 모바일 앱 형태로 최적화되어 있다.

- **앱**: https://qkr29151202-png.github.io/Fitness-log/
- **내 공간**: https://qkr29151202-png.github.io/Fitness-log/?user={닉네임}
- **AI·자동화용 규격서**: [AI_GUIDE.md](AI_GUIDE.md)
- **범용 입력 스크립트**: [scripts/fitness_quick.py](scripts/fitness_quick.py)

---

## 사용법 (사람)

1. `?user={닉네임}` 주소로 들어간다. 처음이면 **내 기록 시작하기**에서 닉네임과 4자리 PIN을 정해 공간을 만든다.
2. 기본 화면은 **열람 모드**다. 편집 UI는 주소 뒤에 `&edit=1`을 붙이거나, PIN으로 잠금을 해제한 뒤 계정 메뉴(`👤 닉네임`)에서 `편집 모드 켜기`로 연다.
3. 한 번 잠금을 해제한 기기에서는 로그아웃(`내 공간 잠그기` / `다른 사용자로 전환`) 전까지 다시 열어도 유지된다. `?user=` 없는 기본 주소로 들어오면 마지막으로 로그인한 사용자를 이어서 연다.
4. 계정 메뉴에서 공유 주소 복사, 목표 설정, 다른 사용자 전환을 할 수 있다.
5. 상단 날짜를 누르면 기록이 있는 날을 표시하는 월간 달력이 열린다.

### 화면 구성 (하단 탭 5개)

| 탭 | 내용 |
|---|---|
| **요약** | 목표 설정 바(유형·목표 체중·D-day·하루 kcal) → 4겹 활동 링(칼로리·단백질·탄수화물·지방) + 당류·남은 칼로리 → 오늘 순 밸런스(적자/초과·이번 주 누적 적자) → 목표 체중 여정 그래프 |
| **식단** | 4겹 링·당류·남은 칼로리, 끼니별 아코디언(아침·점심·저녁·간식 — 탭하면 음식 목록 펼침), 음식 추가·수정·삭제(편집 모드) |
| **운동** | 시간대별 지금/다음 예정 운동 히어로(목표 세트 + 예정 근력 운동은 [▶ 루틴 시작] → 부위별 5단계 루틴 위저드 — 종목별 미니 동작 SVG + 한 줄 설명), **이번 주 운동**(운동별 수행 횟수 표시 전용 타일 · 클릭 없음), 보조 운동 가이드, 4주 주기화 배너, 이번 주 운동 기록(목표 vs 실제 2열). 보조 선택은 기본 3종 + 부위별 확장 후보(회사 헬스장 실제 보유 기구 · 역할 태그) + 직접 입력. 편집 모드에서 루틴을 끝까지 마치면 `assistLogs` 저장과 함께 연결된 예정 운동을 완료 처리하고 Step 2(메인) 실제 세트를 `workout.detail`에 반영 |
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
