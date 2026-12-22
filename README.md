# 운동&식단

도협님 개인 운동·식단 트래커 (정적 HTML GitHub Pages + Firestore 멀티유저).

- 앱: `index.html`
- 기록 저장: Firestore `fitness_users/<userId>` 문서 (사용자별 공간, `data`는 아래 `data.json` 구조와 동일). 도협님 공간은 `?user=도협` (개인 PIN).
- 공개 `data.json`: 개인 기록 없이 빈 예시 템플릿만 둔다. `?mode=personal` 폴백 화면이 이 템플릿을 읽는다.
- 앱에서 추가·수정한 기록은 `localStorage` 임시값이 아니라 Firestore 문서에 곧바로 저장된다.
- 식단 일일 목표(`2,600 kcal`, 탄 325g · 단 163g · 지 72g, 당류 상한 65g)는 고정 — 유산소 소모 칼로리를 더하지 않음
- 하단 탭 4개: `🍽️ 식단` · `🏋️ 운동` · `🏆 PR·루틴` · `📊 체성분`

## data.json 구조

- `profile`: `{ name, weightKg, heightCm, baseTdee, targetWeightKg, targetWeeklyKg }` — `baseTdee`는 비운동 기준 일상 소비(2,400 kcal), `targetWeightKg`는 목표 체중(78kg — 체성분 체중 차트의 `목표 78.0kg (표준)` 기준선·남은 체중 계산에 사용), `targetWeeklyKg`는 목표 감량 속도(주 −0.4kg → 하루 −440 kcal 적자)
- `goals`: 일일 목표 (칼로리·탄단지·당류 상한)
- `presets`: 원터치 추가 프리셋
- `days["YYYY-MM-DD"].meals[]`: `{ meal: 아침|점심|저녁|간식, name, amount, kcal, carbs, protein, fat, sugar }`
- `days["YYYY-MM-DD"].workouts[]`: `{ time, focus, title, status: "planned"|"done", plan, detail, burnedKcal }`
  - `status: "planned"` → `plan`(목표 세트·무게·횟수)을 `예정` 배지와 함께 표시, `detail`은 비워 둠
  - `status: "done"` (또는 `status` 없음) → `detail`(실제 수행 기록)을 `실제` 배지와 함께 표시, `plan`이 있으면 왼쪽 `목표` 열에 나란히(2열) 표시
  - `burnedKcal`: 추정 소모 칼로리(완료 운동은 `약 N kcal 소모`, 예정 운동은 `예상 약 N kcal`) — 운동 탭 안에서만 참고 표시
  - 채팅으로 실제 수행 기록을 받으면 해당 운동을 `status: "done"`으로 바꾸고 `detail`에 실제 기록을 적음
- 오늘 에너지 밸런스(운동 탭 카드): 총 소비 = `baseTdee` + 오늘 `done` 운동의 `burnedKcal` 합(`planned` 제외) · 순 밸런스 = 오늘 식단 섭취 − 총 소비 · 예상 주간 체중 변화 = 순 밸런스 × 7 ÷ 7,700 · 월간 = 순 밸런스 × 30 ÷ 7,700. 식단 탭 목표(`2,600 kcal`)·남은 섭취량에는 합산하지 않음
  - 목표 페이스(주 −0.4kg = 하루 −440 kcal 적자)보다 느리면(순 밸런스 > −440 kcal) `💡 목표 페이스(주 −0.4kg)보다 느려요 → 계단/유산소 N분 추가 추천`(부족분 ÷ 9 kcal/분 올림), 아니면 `✅ 목표 페이스(주 −0.4kg) 순항 중` 표시
- `inbody`: 인바디 핏플러스 기록
  - `latest`: 최근 인바디 측정 `{ date, weightKg, skeletalMuscleKg, bodyFatPct, musclePercentile }`
  - `standardWeightKg`: 체중 차트 기준선 fallback (78.0kg). `profile.targetWeightKg`가 있으면 그 값을 우선 사용
  - `history[]`: `{ date, weightKg, skeletalMuscleKg, bodyFatPct, note }` (미측정 값은 `null`)
  - `📊 체성분` 탭에서 체중·골격근량·체지방률 추이를 전환하며 보고, `＋ 인바디 기록`으로 기록을 더할 수 있음 (`측정 기록` 카드는 기본 접힘, 헤더 탭으로 펼침)
- 상단 날짜(`12월 22일 (화)`)를 탭하면 월간 달력 팝업(기록 있는 날 점, 오늘 하이라이트, `오늘로 이동`)이 열림 — 앱을 열면 항상 오늘 날짜로 시작
- `program`: 4주 주기화(`currentWeek.start` + `cycleWeek`, 주차별 `repsSets` 권장 횟수·세트) · 대표운동 5종 PR · 평일 루틴

## GitHub Pages

`Settings → Pages → Build and deployment → Source: Deploy from a branch → gh-pages / (root)`
- 소스(기본 브랜치): `main`
- 배포 브랜치: `gh-pages` — `main`에 커밋한 뒤 `git push origin main` 과 `git push origin main:gh-pages` 둘 다 푸시
주소: `https://qkr29151202-png.github.io/Fitness-log/`

## 멀티유저·직접 입력 모드 (2026-12-22 라이브)

- `index.html` 상단 `FIREBASE_CONFIG` 에 Firebase 웹 앱 SDK 설정값이 들어 있다 (`projectId: fitness-log-bf1c3`, Firestore `asia-northeast3`).
  - 기본 주소는 시작 화면(멀티유저 랜딩 — 개인 `data.json` 미노출). 예전처럼 개인 `data.json` 화면을 보려면 `?mode=personal`.
  - Firestore 보안 규칙은 **테스트 모드**로 열려 있다 — 만료일 **`2027-01-21`** (만료 전 규칙 연장 필요).
- 사용자 공간 URL: `?user=<닉네임>` (공백은 `-`로 바뀜). 없으면 시작 화면 → `내 기록 시작하기`(닉네임 + 4자리 PIN) 또는 `기존 기록 불러오기`.
- 저장 위치: Firestore `fitness_users/<userId>` 문서 `{ userId, nickname, pinAlgo, pinSalt, pinHash, createdAt, updatedAt, data }` — `data`는 `data.json`과 같은 구조. 오프라인·SDK 로드 실패 시 `localStorage`의 `fitness_user_v1_<userId>` 로 대체.
- PIN은 `pinSalt + ':' + PIN` 의 SHA-256 해시만 저장(평문 없음). 프론트엔드 잠금이라 Firestore 보안 규칙과 별개 — 민감 정보 용도가 아니므로 공개 문서 규칙이어도 무방한 수준으로만 쓸 것.
- 직접 입력: `+ 식단 추가`(끼니·음식명·분량·kcal·탄단지·당류, 수정·삭제), `+ 운동 추가`(시간대·종류·상태 예정/완료·이름·상세·계획·소모 kcal, 예정→완료 원클릭 토글·수정·삭제), `+ 인바디 기록`(날짜·체중·골격근량·체지방률·FitScore, 수정·삭제), `목표 설정`(목표 체중·일자·일일 kcal/탄단지/당류·기본 소비 kcal·주간 감량).
- 계정 메뉴(상단 `👤 닉네임`): 공유 주소 복사, 목표 설정, 내 공간 잠그기, 다른 사용자로 전환.
- **관리자 전용 `👥 전체 사용자 보기`** (2026-12-22 추가): 잠금 해제한 사용자가 `도협`일 때만 계정 메뉴에 나타난다.
  - `fitness_users` 컬렉션 전체를 조회해 닉네임·최근 업데이트·오늘 섭취 kcal·최근 체중·오늘 운동 요약을 목록으로 보여준다.
  - 사용자를 탭하면 PIN 없이 **읽기 전용**으로 그 사람의 식단·운동·PR·체성분을 열람하고, 상단 `👀 {닉네임} 열람 중 · 돌아가기` 배너로 도협님 화면에 돌아온다. 열람 중에는 추가·수정·삭제·목표 설정 버튼이 숨겨지고 액션도 막힌다.
  - 다른 사용자 공간에서는 버튼이 렌더링되지 않는다.

## UI 리뉴얼 · 성장 그래프 · 끼니 아코디언 (2026-12-22)

- **나이키(NTC/NRC) 스타일 UI**: 라이트(화이트/쿨그레이 + 딥블랙) · 다크(매트 블랙/카본 + 볼트 라임 `#D4FF00`) 하이컨트라스트, 1px 헤어라인·8~12px 라운드, 이모지 대신 미니멀 모노라인 SVG 아이콘(하단 탭바 포함). 핵심 수치(칼로리·남은 섭취·순 밸런스·체중·PR 성장폭)는 큰 볼드 tabular 숫자(`DIN Alternate` 계열), 보조 라벨은 작고 정갈하게.
- **PR 중량 성장 그래프 (`PR·루틴` 탭 상단)**: `program.lifts[].history: [{ date, weight, reps }]`만 추적(PR 추가·수정 모달에서 기록한 최고기록 전용 — `days[].workouts`의 일상·4주차 디로딩 무게는 섞지 않음, `PR ONLY` 태그로 명시).
  - 새 PR 추가 시 오늘 1점 생성, 수정 시 같은 날 기록은 갱신·다른 날은 누적. `history`가 없던 기존 lift는 `createdAt` 날짜(없으면 오늘) 1점으로 자동 초기화.
  - 종목 칩(`data-action="pick-lift"`) 또는 대표운동 PR 카드 자체를 탭하면 해당 종목 그래프로 포커스. 상단에 시작일 대비 성장량 `+N kg`, `+N%` 강조.
  - 기록이 많으면(12개+) 점 라벨은 최대 5개(시작·최신 항상), 마커는 일정 간격으로 솎아내고 겹침 0건. 선은 부드러운 베지어 곡선.
- **체성분 요약**: 체중·골격근량·체지방률 타일 아래 `시작 대비 +0.2kg` 식 변화 배지(감량·체지방 감소, 골격근 증가가 긍정 방향) + `첫 기록 ~ 최신 · N일` 행. 체중 추이 차트도 부드러운 곡선·X축 라벨 중복 제거·마커/라벨 솎아내기 적용.
- **식단 끼니 아코디언**: 끼니 카드는 기본 접힘(헤더 한 줄 `아침 · 430 kcal · 탄46 단21 지18g`), 헤더(`data-action="toggle-meal"`) 탭으로 펼침. 편집 모드에서는 항상 펼쳐지고 음식 추가/수정 시 해당 끼니가 자동으로 펼쳐진다.

## Apple Fitness 다크 리뉴얼 · 요약 탭 · 4겹 활동 링 (2026-12-22)

- **기본 테마 = Apple Fitness 리얼 블랙 다크**(`#000000` 바탕 · `#1C1C1E` 카드 · `#2C2C2E` 내부 타일 · `border-radius: 18px`). 라이트 모드는 `html[data-theme="light"]` CSS와 계정 메뉴(`내 공간 메뉴`)의 `라이트 모드로 전환` / `다크 모드로 전환` 토글로만 켜고 끈다(`localStorage.fitness_theme`, 기본 다크).
- **숫자 폰트**: 큰 숫자·단위 클래스가 `ui-rounded, 'SF Pro Rounded', Pretendard Variable`(iOS Safari에서 애플 피트니스와 같은 둥근 숫자) + `tabular-nums`. 한글 본문은 Pretendard 유지.
- **하단 탭바 5탭**: `요약`(기본 첫 화면) · `식단` · `운동` · `PR·루틴` · `체성분`. 좌우 여백이 있는 둥근 캡슐 플로팅 Liquid Glass 바(`rgba(38,38,42,.58)` + blur 28px + 유리 테두리/하이라이트)와 활성 탭을 따라 미끄러지는 유리 알약 인디케이터(`.tab-pill-indicator`, spring 0.34s). 콘텐츠는 탭 전환 시 `tabEnter` 0.22s로 부드럽게 펼쳐진다.
- **`요약` 탭 (첫 화면)**: 상단 4겹 활동 링 카드(칼로리 `#FA114F` · 단백질 `#A6FF00`/`#5CE600` · 탄수화물 `#00C7FC`/`#00BFF5` · 지방 `#BF5AF2`/`#9B51E0`) + 당류·남은 칼로리 2칸 타일. 카드를 탭하면 `식단` 탭으로 이동. 아래 2열 타일 4개(오늘 소모 → 운동 · 다음/지금 운동 → 운동 · 체성분 → 체성분 · 대표 PR → PR·루틴)는 우측 상단 `›` 쉐브론 배지가 붙고 탭하면 각 상세 탭으로 이동한다. 링은 렌더 시 빈 상태에서 `stroke-dashoffset`이 0.7s `cubic-bezier(0.22,1,0.36,1)`로 차오른다.
- **식단 탭**: 상단에 같은 4겹 링 카드(지방은 링에 포함, 아래 타일은 당류·남은 칼로리 2칸) + 탄단지 비율 바 + 끼니 아코디언. 링·타일 숫자는 `font-variant-numeric: tabular-nums`.
- **터치감**: 요약 링 카드·타일 등 클릭 가능한 카드는 `:active { transform: scale(0.97) }` `0.14s cubic-bezier(0.22,1,0.36,1)`.
- **컬러 규율**: 4가지 링 색(레드·라임·블루·퍼플)은 4겹 링과 그 오른쪽 4줄 수치에서만 사용. 보조 타일(당류·남은 칼로리)과 2열 요약 타일의 큰 숫자는 화이트(라이트는 `#111111`)로 통일하고, 라임은 진행 바·성장 배지 등 최소 포인트에만 사용(초과 경고는 은은한 레드 보조 텍스트).

## 요약 탭 재편 · 스마트 목표 설정 · 자동 팝업 · 리퀴드드래그 탭바 (2026-12-22)

- **요약 탭**: 최상단 슬림 `목표 설정` 바(유형·목표 체중·D-day·하루 kcal 한 줄 요약 + `설정 ›`, 열람 모드에서도 표시·탭 시 목표 시트) → 4겹 링 카드 → 2열 타일(`오늘 소모` · `다음 운동`) → 풀-와이드 `목표 체중 여정` 그래프 카드(체성분 탭 차트 렌더러 재사용, 목표 페이스 점선 + 실측 점, 카드 탭 → `체성분` 탭) + `목표 수정` 버튼(탭 시 목표 시트). 기존 `체성분`·`대표 PR` 타일은 제거.
- **스마트 목표 설정 시트** (`#goal-form`): 목표 유형(체중 감량/유지/증량) · 현재 체중(최신 인바디 자동 채움) · 키 · 성별 · 활동 수준(적음/보통/활동적) · 목표 체중 · 목표일. 입력할 때마다 Mifflin-St Jeor BMR(30세 기준) × 활동계수(1.2/1.45/1.7) → TDEE와 목표 속도 기준 **하루 섭취 kcal·탄단지** · **운동 권장량**을 실시간 미리보기. 안전 범위(주 체중 1%·최대 1kg)와 최소 섭취(남 1,500/여 1,200 kcal) 가드 + 경고, `칼로리·탄단지 직접 조정` 접이식. 본인 잠금 해제 상태면 열람 모드에서도 열고 저장 가능(관리자 타인 열람은 불가).
  - 저장: `goals`에 `dailyKcal·proteinG·carbsG·fatG·targetWeightKg·targetDate·targetWeeklyKg·heightCm·sex·activityLevel·goalType·goalConfigured·goalUpdatedAt·baseTdee`와 기존 호환 필드(`calories·protein·carbs·fat`, `profile.target*`)를 함께 기록해 `요약·식단·체성분`에 즉시 반영.
- **자동 팝업**: 신규 가입 직후(`goalConfigured` 없음) 목표 설정 시트 자동 오픈. 목표일 도래(`today >= targetDate`, 해당 목표일에 대해 미갱신·오늘 `나중에` 미클릭) 시 시작/현재 체중·목표 대비 달성 여부(진행 중/목표 달성) 결과 시트 자동 오픈 → `다음 목표 설정하기` / `나중에`(`localStorage.fitness_goal_due_dismissed_<uid>` = `<targetDate>_<today>`). 기존 데이터는 `targetWeightKg`·`targetDate`가 있으면 설정된 것으로 간주.
- **탭바 리퀴드 글래스 드래그(스크러빙)**: `#tabbar`에서 8px 이상 가로 드래그 시 물방울 캡슐(`#tab-pill`)이 확대·글래스 테두리 강조되며 손가락 X를 따라 이동, 속도에 따라 늘어남·기울임(wobble), 지나가는 탭 실시간 하이라이트 → 손을 떼면 가까운 탭으로 `jellyWobble` 탄성 애니메이션과 함께 전환. 짧은 탭(<8px)은 기존 클릭 그대로, 클릭 전환에도 젤리 흔들림 적용.
- **탭 전환 애니메이션**: 실제 탭이 바뀔 때만 `viewEnter`(260ms, 방향성 translateX ±14px + scale 0.988 → 1 크로스 페이드), 같은 탭 재렌더는 애니메이션 없음.

## 운동 상세 2열 세로 배치 (2026-12-22)

- 운동 탭 `이번 주 운동 기록` 항목을 탭해 펼치면 **좌우 2열(1fr 1fr · gap 10px)** — 왼쪽 `목표`(plan · 노란 배지) / 오른쪽 `실제`(detail · 녹색 배지)를 각각 세로 한 줄씩 나열한다. 완료 운동에서도 `목표`를 함께 유지한다.
- 구분자 `·` `/` `→` `->` `,` 줄바꿈(괄호 밖)으로 분해하며, 문장 끝 `(3세트 · 리커버리)`·`(3세트)`·`× 3세트`의 세트 요약은 헤더 배지(`.wo-sum-pill`)로 분리한다.
- 목표 문구 정리: 시간만 있는 토큰(`06:50~07:30`) 제거, `스쿼트 워밍업 …` → `워밍업 …`, `본세트` → `본`, `N주차`·`디로딩`·`회복` 문구는 아래 각주(`.wo-note`)로 분리.
- 글씨 크기 `14.5px` · 줄간격 `1.5`(2열에서도 읽기 크기), 각 열은 `--card2` 타일 배경. 예정(planned) 운동은 오른쪽 `실제` 열에 `— 운동 전`을 흐리게 표시.
- 목표와 실제가 모두 있는 완료 항목만 2열이고, 한쪽만 있는 기록(예: 오늘 날짜 이전 완료 기록에 detail만 있는 경우)은 1열 전체 너비로 표시한다. `18:00` 시간대 히어로 카드도 같은 2열 본문을 사용한다.
