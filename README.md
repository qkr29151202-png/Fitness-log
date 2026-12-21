# 운동&식단

도협님 개인 운동·식단 트래커 (정적 HTML + `data.json`, GitHub Pages).

- 앱: `index.html`
- 데이터: `data.json` (채팅으로 기록을 말하면 어시스턴트가 이 파일을 수정해 커밋·푸시)
- 앱에서 급하게 추가한 항목은 기기 `localStorage`의 `fitness_local_entries`에 임시 저장되고 `data.json`과 합쳐 표시됨
- 식단 일일 목표(`2,600 kcal`, 탄 325g · 단 163g · 지 72g, 당류 상한 65g)는 고정 — 유산소 소모 칼로리를 더하지 않음

## data.json 구조

- `goals`: 일일 목표 (칼로리·탄단지·당류 상한)
- `presets`: 원터치 추가 프리셋
- `days["YYYY-MM-DD"].meals[]`: `{ meal: 아침|점심|저녁|간식, name, amount, kcal, carbs, protein, fat, sugar }`
- `days["YYYY-MM-DD"].workouts[]`: `{ time, focus, title, detail }`
- `program`: 4주 주기화(`currentWeek.start` + `cycleWeek`) · 대표운동 5종 PR · 평일 루틴

## GitHub Pages

`Settings → Pages → Build and deployment → Source: Deploy from a branch → main / (root) → Save`
주소: `https://qkr29151202-png.github.io/fitness-log/`
