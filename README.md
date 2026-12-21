# 운동&식단

도협님 개인 운동·식단 트래커 (정적 HTML + `data.json`, GitHub Pages).

- 앱: `index.html`
- 데이터: `data.json` (채팅으로 기록을 말하면 어시스턴트가 이 파일을 수정해 커밋·푸시)
- 앱에서 급하게 추가한 항목은 기기 `localStorage`의 `fitness_local_entries`에 임시 저장되고 `data.json`과 합쳐 표시됨
- 식단 일일 목표(`2,600 kcal`, 탄 325g · 단 163g · 지 72g, 당류 상한 65g)는 고정 — 유산소 소모 칼로리를 더하지 않음
- 하단 탭 4개: `🍽️ 식단` · `🏋️ 운동` · `🏆 PR·루틴` · `📊 체성분`

## data.json 구조

- `profile`: `{ name, weightKg, heightCm, baseTdee, targetWeightKg, targetWeeklyKg }` — `baseTdee`는 비운동 기준 일상 소비(2,400 kcal), `targetWeightKg`는 목표 체중(78kg — 체성분 체중 차트의 `목표 78.0kg (표준)` 기준선·남은 체중 계산에 사용), `targetWeeklyKg`는 목표 감량 속도(주 −0.4kg → 하루 −440 kcal 적자)
- `goals`: 일일 목표 (칼로리·탄단지·당류 상한)
- `presets`: 원터치 추가 프리셋
- `days["YYYY-MM-DD"].meals[]`: `{ meal: 아침|점심|저녁|간식, name, amount, kcal, carbs, protein, fat, sugar }`
- `days["YYYY-MM-DD"].workouts[]`: `{ time, focus, title, status: "planned"|"done", plan, detail, burnedKcal }`
  - `status: "planned"` → `plan`(목표 세트·무게·횟수)을 `예정` 배지와 함께 표시, `detail`은 비워 둠
  - `status: "done"` (또는 `status` 없음) → `detail`(실제 수행 기록)을 `완료` 배지와 함께 표시, `plan`이 있으면 아래에 `목표`로 함께 표시
  - `burnedKcal`: 추정 소모 칼로리(완료 운동은 `약 N kcal 소모`, 예정 운동은 `예상 약 N kcal`) — 운동 탭 안에서만 참고 표시
  - 채팅으로 실제 수행 기록을 받으면 해당 운동을 `status: "done"`으로 바꾸고 `detail`에 실제 기록을 적음
- 오늘 에너지 밸런스(운동 탭 카드): 총 소비 = `baseTdee` + 오늘 `done` 운동의 `burnedKcal` 합(`planned` 제외) · 순 밸런스 = 오늘 식단 섭취 − 총 소비 · 예상 주간 체중 변화 = 순 밸런스 × 7 ÷ 7,700 · 월간 = 순 밸런스 × 30 ÷ 7,700. 식단 탭 목표(`2,600 kcal`)·남은 섭취량에는 합산하지 않음
  - 목표 페이스(주 −0.4kg = 하루 −440 kcal 적자)보다 느리면(순 밸런스 > −440 kcal) `💡 목표 페이스(주 −0.4kg)보다 느려요 → 계단/유산소 N분 추가 추천`(부족분 ÷ 9 kcal/분 올림), 아니면 `✅ 목표 페이스(주 −0.4kg) 순항 중` 표시
- `inbody`: 인바디 핏플러스 기록
  - `latest`: 최근 인바디 측정 `{ date, weightKg, skeletalMuscleKg, bodyFatPct, musclePercentile }`
  - `standardWeightKg`: 체중 차트 기준선 fallback (78.0kg). `profile.targetWeightKg`가 있으면 그 값을 우선 사용
  - `history[]`: `{ date, weightKg, skeletalMuscleKg, bodyFatPct, note }` (미측정 값은 `null`)
  - `📊 체성분` 탭에서 체중·골격근량·체지방률 추이를 전환하며 보고, `＋ 체중·인바디 기록 추가`로 임시 기록을 더할 수 있음
- `program`: 4주 주기화(`currentWeek.start` + `cycleWeek`, 주차별 `repsSets` 권장 횟수·세트) · 대표운동 5종 PR · 평일 루틴

## GitHub Pages

`Settings → Pages → Build and deployment → Source: Deploy from a branch → gh-pages / (root)`
- 소스(기본 브랜치): `main`
- 배포 브랜치: `gh-pages` — `main`에 커밋한 뒤 `git push origin main` 과 `git push origin main:gh-pages` 둘 다 푸시
주소: `https://qkr29151202-png.github.io/Fitness-log/`
