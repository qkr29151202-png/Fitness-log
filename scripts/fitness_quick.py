#!/usr/bin/env python3
"""득근득근 빠른 입력 — Firestore `fitness_users/<닉네임>` 원커맨드 유틸리티

식단·운동을 매번 스키마 탐색 없이 1줄 명령으로 반영하기 위한 범용 스크립트.
Firestore 프로젝트 `fitness-log-bf1c3` · 문서 `fitness_users/<닉네임>` (테스트 모드, 인증 없음).

대상 사용자는 `--user 닉네임`(또는 환경변수 `FITNESS_USER`)으로 지정한다.
지정하지 않으면 `도협` 계정을 사용한다. 닉네임은 앱의 `?user=` 값과 같은 규칙으로
정규화된다(NFC, 앞뒤 공백 제거, 공백 → `-`, 최대 40자).

쓰기는 항상
  POST .../documents:commit
  + writes[0].updateMask.fieldPaths (바꿀 필드만)
  + writes[0].currentDocument.updateTime (읽은 시점의 문서 버전 선조건)
으로만 한다. 저장 후 문서를 다시 읽어 반영 내용과 그날 요약을 출력한다.
`--dry-run` 은 GET 조회만 하고 커밋 본문·변경 결과·요약을 보여 주며 아무것도 쓰지 않는다.

서브커맨드
  add-meal          --date YYYY-MM-DD --meal 아침|점심|저녁|간식 --time HH:MM --name ... --amount ...
                    --kcal ... --carbs ... --protein ... --fat ... --sugar ... [--note ...] [--dry-run]
  complete-workout  --date YYYY-MM-DD --match <id 또는 focus/title 일부> [--detail ...] [--kcal ...] [--dry-run]
  add-workout       --date YYYY-MM-DD --time ... --focus ... --title ... [--plan ...] [--detail ...]
                    [--kcal ...] [--status planned|done] [--dry-run]
  delete-meal       --date YYYY-MM-DD --match <id 또는 name/meal/time 일부> [--dry-run]
  delete-workout    --date YYYY-MM-DD --match <id 또는 focus/title/time 일부> [--dry-run]
                    (id 완전 일치를 우선하고, 없으면 id/지정 필드 부분일치. 후보가 정확히 1건일 때만
                     삭제하고 0건이거나 2건 이상이면 후보 목록을 보여 주고 exit 2 — 추측 삭제하지 않는다.)

공통 옵션(--user 는 서브커맨드 앞뒤 어디에나 둘 수 있다)
  --user, -u        대상 닉네임 (기본: $FITNESS_USER, 없으면 도협)

예)
  # 도협(기본) 계정
  python3 scripts/fitness_quick.py add-meal --date 2026-12-23 --meal 점심 --time 12:10 \
      --name "닭가슴살 도시락" --amount "1개" --kcal 560 --carbs 62 --protein 42 --fat 14 --sugar 6 --dry-run
  python3 scripts/fitness_quick.py complete-workout --date 2026-12-23 --match 유산소 --detail 40분 --kcal 370 --dry-run
  python3 scripts/fitness_quick.py add-workout --date 2026-12-23 --time 21:30~22:10 --focus 유산소 \
      --title "유산소 40분 (계단 등)" --plan 40분 --status planned --dry-run
  python3 scripts/fitness_quick.py delete-meal --date 2026-12-23 --match 아메리카노 --dry-run
  python3 scripts/fitness_quick.py delete-workout --date 2026-12-23 --match 유산소 --dry-run

  # 다른 사용자 계정 (예: 성학)
  python3 scripts/fitness_quick.py --user 성학 add-meal --date 2026-12-23 --meal 점심 --time 12:10 \
      --name "김치찌개" --amount "1인분" --kcal 480 --carbs 40 --protein 28 --fat 22 --sugar 6 --dry-run
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import date as date_cls, datetime, timezone
from zoneinfo import ZoneInfo

PROJECT_ID = "fitness-log-bf1c3"
DATABASE = "(default)"
COLLECTION = "fitness_users"
DEFAULT_USER = "도협"
USER_ENV = "FITNESS_USER"
USER_ID = DEFAULT_USER

BASE_URL = f"https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/{DATABASE}/documents"
DOC_NAME = f"projects/{PROJECT_ID}/databases/{DATABASE}/documents/{COLLECTION}/{USER_ID}"
DOC_URL = f"{BASE_URL}/{COLLECTION}/{urllib.parse.quote(USER_ID)}"
COMMIT_URL = f"{BASE_URL}:commit"


def slugify_user(raw):
    """앱의 `?user=` → userId 정규화와 같은 규칙."""
    s = unicodedata.normalize("NFC", str(raw or "")).strip()
    s = re.sub(r"\s+", "-", s)
    s = re.sub(r"[\/\\#?%&]+", "", s)
    s = re.sub(r"^\.+$", "", s)
    return s[:40]


def set_user(user):
    """대상 문서(DOC_NAME·DOC_URL)를 --user 기준으로 바꾼다."""
    global USER_ID, DOC_NAME, DOC_URL
    uid = slugify_user(user)
    if not uid:
        raise UserError("--user 값이 비어 있거나 사용할 수 없습니다.")
    USER_ID = uid
    DOC_NAME = f"projects/{PROJECT_ID}/databases/{DATABASE}/documents/{COLLECTION}/{uid}"
    DOC_URL = f"{BASE_URL}/{COLLECTION}/{urllib.parse.quote(uid)}"

KST = ZoneInfo("Asia/Seoul")
MEALS = ("아침", "점심", "저녁", "간식")
STATUS_LABEL = {"planned": "예정", "done": "완료"}

# 앱(index.html)의 입력 형식 검증과 같은 규칙 — 저장 전에 같은 문구로 막는다.
WORKOUT_ERR_CARDIO = "유산소 운동은 시간(예: 40분)만 입력할 수 있습니다."
WORKOUT_ERR_STRENGTH = (
    "근력 운동은 '무게kg×횟수회' 형식만 입력할 수 있습니다. "
    "시간·종목명·'한쪽' 문구는 빼주세요 (예: 25kg×8회 · 30kg×8회)."
)
WORKOUT_ERR_PLATE = "원판 종목은 한쪽 5kg 단위(0, 5, 10, 15...)만 입력할 수 있습니다."

CARDIO_RE = re.compile(r"유산소|러닝|계단|사이클|걷기|트레드밀|running|cycle|walk|treadmill", re.I)
TOKEN_SPLIT_RE = re.compile(r"[·•・ㆍ,，\n\/]+|->|→")
CARDIO_TOKEN_RE = re.compile(
    r"\d+(?:\.\d+)?(?:\s*:\s*\d{2})?\s*(?:시간|분|초|km|m|미터)?"
    r"(?:\s*\d+(?:\.\d+)?\s*(?:분|초))?"
    r"(?:\s*[~\-–]\s*\d+(?:\.\d+)?\s*(?:시간|분|초|km|m|미터))?",
    re.I,
)
STRENGTH_TOKEN_RE = re.compile(
    r"^(\d+(?:\.\d+)?)\s*kg\s*[×xX*]\s*(\d+)\s*(?:회)?(?:\s*PR)?$", re.I
)
CARDIO_UNIT_RE = re.compile(r"시간|분|초|km|m|미터|:", re.I)


class UserError(Exception):
    """입력값·매칭 등 사용자가 고칠 수 있는 오류 (종료 코드 2)."""


# ---------------------------------------------------------------------------
# Firestore 값 <-> Python 값
# ---------------------------------------------------------------------------
def fs_to_py(v):
    if not isinstance(v, dict):
        return v
    if "stringValue" in v:
        return v["stringValue"]
    if "integerValue" in v:
        return int(v["integerValue"])
    if "doubleValue" in v:
        return float(v["doubleValue"])
    if "booleanValue" in v:
        return bool(v["booleanValue"])
    if "nullValue" in v:
        return None
    if "timestampValue" in v:
        return v["timestampValue"]
    if "mapValue" in v:
        return {k: fs_to_py(x) for k, x in (v["mapValue"].get("fields") or {}).items()}
    if "arrayValue" in v:
        return [fs_to_py(x) for x in (v["arrayValue"].get("values") or [])]
    return None


def py_to_fs(v):
    """앱(Firestore JS SDK)과 같은 방식: 정수는 integerValue, 소수는 doubleValue."""
    if v is None:
        return {"nullValue": None}
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, float):
        if math.isfinite(v) and abs(v - round(v)) < 1e-9:
            return {"integerValue": str(int(round(v)))}
        return {"doubleValue": v}
    if isinstance(v, str):
        return {"stringValue": v}
    if isinstance(v, list):
        return {"arrayValue": {"values": [py_to_fs(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: py_to_fs(x) for k, x in v.items()}}}
    raise TypeError(f"Firestore로 인코딩할 수 없는 값: {type(v).__name__} {v!r}")


# ---------------------------------------------------------------------------
# Firestore REST
# ---------------------------------------------------------------------------
def fetch_doc():
    req = urllib.request.Request(DOC_URL, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read().decode("utf-8"))


def decode_doc(doc):
    data_raw = ((doc.get("fields") or {}).get("data") or {}).get("mapValue", {}).get("fields", {})
    data = {k: fs_to_py(v) for k, v in data_raw.items()}
    days = data.get("days") if isinstance(data.get("days"), dict) else {}
    return data, days


def day_lists(days, dt):
    day = days.get(dt) if isinstance(days.get(dt), dict) else {}
    meals = list(day.get("meals") or [])
    workouts = list(day.get("workouts") or [])
    return meals, workouts


def build_commit_body(update_time, dt, field, items, now):
    """documents:commit 요청 본문 — 바꿀 필드만 updateMask로 지정하고 updateTime을 선조건으로 건다."""
    utc = utc_iso(now)
    return {
        "writes": [
            {
                "update": {
                    "name": DOC_NAME,
                    "fields": {
                        "updatedAt": {"stringValue": utc},
                        "data": {
                            "mapValue": {
                                "fields": {
                                    "updatedAt": {"stringValue": utc},
                                    "days": {
                                        "mapValue": {
                                            "fields": {
                                                dt: {
                                                    "mapValue": {
                                                        "fields": {
                                                            field: {
                                                                "arrayValue": {
                                                                    "values": [py_to_fs(x) for x in items]
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    },
                                }
                            }
                        },
                    },
                },
                "updateMask": {
                    "fieldPaths": [f"data.days.`{dt}`.{field}", "data.updatedAt", "updatedAt"]
                },
                "currentDocument": {"updateTime": update_time},
            }
        ]
    }


def commit(body):
    req = urllib.request.Request(
        COMMIT_URL,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# 시간·숫자·문자열 검증
# ---------------------------------------------------------------------------
def now_kst():
    return datetime.now(KST)


def kst_iso(now):
    return now.strftime("%Y-%m-%dT%H:%M:%S") + "+09:00"


def utc_iso(now):
    return now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f") + "Z"


def validate_date(s):
    s = str(s or "").strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        raise UserError(f"--date 는 YYYY-MM-DD 형식이어야 합니다: {s!r}")
    try:
        date_cls.fromisoformat(s)
    except ValueError:
        raise UserError(f"--date 가 실제 날짜가 아닙니다: {s!r}")
    return s


def validate_meal(s):
    s = str(s or "").strip()
    if s not in MEALS:
        raise UserError(f"--meal 은 {'|'.join(MEALS)} 중 하나여야 합니다: {s!r}")
    return s


def validate_meal_time(s):
    s = str(s or "").strip()
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", s)
    if not m or not (0 <= int(m.group(1)) <= 23) or not (0 <= int(m.group(2)) <= 59):
        raise UserError(f"--time 은 HH:MM(24시간) 형식이어야 합니다: {s!r}")
    return f"{int(m.group(1)):02d}:{m.group(2)}"


def require_text(s, flag):
    s = str(s or "").strip()
    if not s:
        raise UserError(f"{flag} 값이 비어 있습니다.")
    return s


def parse_number(text, flag, integer=False):
    try:
        v = float(str(text).strip())
    except ValueError:
        raise UserError(f"{flag} 값이 숫자가 아닙니다: {text!r}")
    if not math.isfinite(v):
        raise UserError(f"{flag} 값이 숫자가 아닙니다: {text!r}")
    if v < 0:
        raise UserError(f"{flag} 값은 0 이상이어야 합니다: {text!r}")
    if integer:
        return int(round(v))
    if abs(v - round(v)) < 1e-9:
        return int(round(v))
    return round(v, 2)


def num_or_zero(v):
    if v is None or v == "":
        return 0
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0


def fmt_n(v):
    n = float(v or 0)
    if abs(n - round(n)) < 1e-9:
        return str(int(round(n)))
    return f"{n:.2f}".rstrip("0").rstrip(".")


# ---------------------------------------------------------------------------
# 앱과 같은 운동 입력 형식 검증 (detail)
# ---------------------------------------------------------------------------
def is_cardio(focus, title):
    return str(focus or "").strip() == "유산소" or bool(CARDIO_RE.search(str(title or "")))


def split_tokens(text):
    s = str(text or "").replace("\r", "")
    return [t.strip() for t in TOKEN_SPLIT_RE.split(s) if t.strip()]


def is_cardio_token(tok):
    t = str(tok or "").strip()
    if not t or re.search("kg", t, re.I):
        return False
    if re.search(r"[×xX*]\s*\d", t) or re.search(r"\d\s*회", t):
        return False
    return bool(CARDIO_TOKEN_RE.fullmatch(t)) and bool(CARDIO_UNIT_RE.search(t))


def norm_plate(s):
    return re.sub(r"[\s\(\)\[\]\{\}·・,.\/_~\-]", "", str(s or "").lower())


def is_plate_title(title):
    s = norm_plate(title)
    if not s:
        return False
    if re.search(
        "덤벨|케이블|렛풀|랫풀|푸쉬다운|푸시다운|풀다운|풀업|푸쉬업|푸시업|딥스|맨몸|싯업|플랭크|크런치|"
        "레그익스텐션|레그컬|레그레이즈|페크|버터플라이|풀오버|어시스트|런지|스텝업|브릿지",
        s,
    ):
        return False
    if "스미스" in s:
        return True
    if "머신" in s:
        return False
    return bool(re.search("벤치|스쿼트|데드리프트|바벨|밀리터리|오버헤드|숄더프레스|티바|t바|레그프레스|굿모닝", s))


def validate_detail(detail, focus, title):
    """반환: 통과 None / 실패 시 앱과 같은 오류 문구."""
    tokens = split_tokens(detail)
    if not tokens:
        return None
    if is_cardio(focus, title):
        return WORKOUT_ERR_CARDIO if any(not is_cardio_token(t) for t in tokens) else None
    weights = []
    for t in tokens:
        m = STRENGTH_TOKEN_RE.match(t)
        if not m:
            return WORKOUT_ERR_STRENGTH
        weights.append(float(m.group(1)))
    if is_plate_title(title):
        if any(abs(w / 5 - round(w / 5)) > 1e-9 for w in weights):
            return WORKOUT_ERR_PLATE
    return None


# ---------------------------------------------------------------------------
# 공통 출력
# ---------------------------------------------------------------------------
def next_id(prefix, dt, items):
    """날짜별 다음 id: m-YYYYMMDD-NN / w-YYYYMMDD-NN (기존 최대 번호 + 1)."""
    compact = dt.replace("-", "")
    pat = re.compile(rf"^{re.escape(prefix)}-{compact}-(\d+)$")
    mx = 0
    for i, it in enumerate(items):
        m = pat.match(str((it or {}).get("id") or ""))
        if m:
            mx = max(mx, int(m.group(1)))
        else:
            # 앱이 id 없는 항목에 자동 부여하는 <prefix>-YYYYMMDD-(i+1) 과 겹치지 않게
            mx = max(mx, i + 1)
    return f"{prefix}-{compact}-{mx + 1:02d}"


def summarize_day(dt, meals, workouts):
    kcal = sum(num_or_zero(m.get("kcal")) for m in meals)
    carbs = sum(num_or_zero(m.get("carbs")) for m in meals)
    protein = sum(num_or_zero(m.get("protein")) for m in meals)
    fat = sum(num_or_zero(m.get("fat")) for m in meals)
    sugar = sum(num_or_zero(m.get("sugar")) for m in meals)
    done = [w for w in workouts if w.get("status") != "planned"]
    planned = [w for w in workouts if w.get("status") == "planned"]
    done_burn = sum(num_or_zero(w.get("burnedKcal")) for w in done)
    plan_burn = sum(num_or_zero(w.get("burnedKcal")) for w in planned)

    meal_part = (
        f"식단 {len(meals)}건 {fmt_n(kcal)} kcal "
        f"(탄 {fmt_n(carbs)} · 단 {fmt_n(protein)} · 지 {fmt_n(fat)}g · 당 {fmt_n(sugar)}g)"
    )
    wo_part = f"운동 {len(workouts)}건"
    if workouts:
        wo_part += f" (완료 {len(done)}"
        if planned:
            wo_part += f" · 예정 {len(planned)}"
        wo_part += f") · 완료 소모 {fmt_n(done_burn)} kcal"
        if planned:
            wo_part += f" · 예정 {fmt_n(plan_burn)} kcal"
    return f"{dt} · {meal_part} · {wo_part}"


def workout_label(w):
    st = STATUS_LABEL.get("planned" if w.get("status") == "planned" else "done")
    return " · ".join(
        [
            str(w.get("id") or "(id 없음)"),
            f"[{st}]",
            str(w.get("focus") or "-"),
            str(w.get("title") or "-"),
            str(w.get("time") or "-"),
        ]
    )


def meal_label(m):
    kcal = f"{fmt_n(m.get('kcal'))} kcal" if m.get("kcal") is not None else "-"
    return " · ".join(
        [
            str(m.get("id") or "(id 없음)"),
            str(m.get("meal") or "-"),
            str(m.get("time") or "-"),
            str(m.get("name") or "-"),
            kcal,
        ]
    )


def print_doc_context(doc, dt, field):
    mask = [f"data.days.`{dt}`.{field}", "data.updatedAt", "updatedAt"]
    print(f"문서   {DOC_NAME}")
    print(f"기준   updateTime {doc.get('updateTime')} (currentDocument.updateTime 선조건)")
    print(f"마스크 {', '.join(mask)}")


def print_entry(title, entry):
    print(f"{title}")
    for line in json.dumps(entry, ensure_ascii=False, indent=2).splitlines():
        print("  " + line)


def reparse_tail(data, days, dt, field, expected, before_list, is_add):
    """커밋 후 재조회 결과를 검증한다. 반환: (ok, 메시지 줄 목록, 재조회 day 목록)."""
    msgs = []
    meals, workouts = day_lists(days, dt)
    items = meals if field == "meals" else workouts
    ok = True

    by_id = [it for it in items if str(it.get("id") or "") == str(expected.get("id"))]
    if len(by_id) != 1:
        ok = False
        msgs.append(f"✗ 재조회에서 id {expected.get('id')} 항목을 {len(by_id)}건 찾았습니다")
    else:
        got = by_id[0]
        diffs = []
        for k, v in expected.items():
            gv = got.get(k)
            if isinstance(v, (int, float)) and isinstance(gv, (int, float)):
                same = abs(float(v) - float(gv)) < 1e-9
            else:
                same = v == gv
            if not same:
                diffs.append(f"{k}: 기대 {v!r} / 실제 {gv!r}")
        if diffs:
            ok = False
            msgs.append("✗ 항목 필드 불일치 — " + " ; ".join(diffs))
        else:
            msgs.append(f"✓ 항목 필드 일치 ({expected.get('id')})")
        # 기존 항목이 그대로인지 (추가면 기존 목록이 앞에 그대로, 완료 처리는 대상 1건만 교체)
        if is_add:
            if got is not None and items[: len(before_list)] != before_list:
                ok = False
                msgs.append("✗ 기존 항목이 변했습니다")
            elif len(items) != len(before_list) + 1:
                ok = False
                msgs.append(f"✗ 항목 수가 {len(before_list)} → {len(items)} (기대 {len(before_list) + 1})")
            else:
                msgs.append("✓ 기존 항목 유지 · 배열 +1건")
        else:
            expected_list = list(before_list)
            for i, it in enumerate(expected_list):
                if str(it.get("id") or "") == str(expected.get("id")):
                    expected_list[i] = expected
            if items == expected_list:
                msgs.append("✓ 기존 항목 유지 · 대상 1건만 변경")
            else:
                ok = False
                msgs.append("✗ 배열 내용이 기대와 다릅니다")
    return ok, msgs, meals, workouts


def check_other_days(before_data, after_data, dt, _field):
    """다른 날짜 데이터가 그대로인지 확인(updateMask가 의도한 날짜·필드만 건드렸는지). 새 날짜 추가는 허용."""
    bd = before_data.get("days") or {}
    ad = after_data.get("days") or {}
    bkeys = {k for k in bd if k != dt}
    akeys = {k for k in ad if k != dt}
    if bkeys != akeys:
        return False, f"✗ 다른 날짜 키가 바뀌었습니다: {sorted(bkeys)} → {sorted(akeys)}"
    for k in bkeys:
        if bd.get(k) != ad.get(k):
            return False, f"✗ 다른 날짜 {k} 내용이 변했습니다"
    return True, "✓ 다른 날짜 데이터 유지"


# ---------------------------------------------------------------------------
# add-meal
# ---------------------------------------------------------------------------
def cmd_add_meal(a):
    dt = validate_date(a.date)
    meal = validate_meal(a.meal)
    time_s = validate_meal_time(a.time)
    name = require_text(a.name, "--name")
    amount = (a.amount or "").strip()
    kcal = parse_number(a.kcal, "--kcal")
    carbs = parse_number(a.carbs, "--carbs") if a.carbs is not None else 0
    protein = parse_number(a.protein, "--protein") if a.protein is not None else 0
    fat = parse_number(a.fat, "--fat") if a.fat is not None else 0
    sugar = parse_number(a.sugar, "--sugar") if a.sugar is not None else 0
    note = (a.note or "").strip()

    now = now_kst()
    doc = fetch_doc()
    before_data, days = decode_doc(doc)
    meals, workouts = day_lists(days, dt)

    eid = next_id("m", dt, meals)
    entry = {"id": eid, "meal": meal, "time": time_s, "name": name, "amount": amount}
    if note:
        entry["note"] = note
    entry.update(
        {
            "kcal": kcal,
            "carbs": carbs,
            "protein": protein,
            "fat": fat,
            "sugar": sugar,
            "updatedAt": kst_iso(now),
        }
    )
    new_meals = meals + [entry]
    body = build_commit_body(doc["updateTime"], dt, "meals", new_meals, now)

    print(f"{'[DRY RUN] ' if a.dry_run else ''}add-meal · {dt} {meal} · {name}")
    print_doc_context(doc, dt, "meals")
    print_entry("추가할 항목", entry)
    print(f"요약(전)       {summarize_day(dt, meals, workouts)}")
    print(f"요약(후, 예상) {summarize_day(dt, new_meals, workouts)}")

    if a.dry_run:
        print("[DRY RUN] Firestore에 쓰지 않았습니다. 실제로 반영하려면 --dry-run 없이 다시 실행하세요.")
        return 0

    res = commit(body)
    wr = (res.get("writeResults") or [{}])[0]
    print(f"커밋 완료 · updateTime {wr.get('updateTime')} · commitTime {res.get('commitTime')}")

    after_doc = fetch_doc()
    after_data, after_days = decode_doc(after_doc)
    ok, msgs, meals2, workouts2 = reparse_tail(after_data, after_days, dt, "meals", entry, meals, True)
    other_ok, other_msg = check_other_days(before_data, after_data, dt, "meals")
    for m in msgs:
        print(f"검증   {m}")
    print(f"검증   {other_msg}")
    print(f"요약(재조회)   {summarize_day(dt, meals2, workouts2)}")
    print(f"문서 updateTime {after_doc.get('updateTime')}")
    return 0 if (ok and other_ok) else 1


# ---------------------------------------------------------------------------
# complete-workout
# ---------------------------------------------------------------------------
def match_workout(workouts, q, dt):
    qs = q.strip()
    exact = [i for i, w in enumerate(workouts) if str(w.get("id") or "") == qs]
    if len(exact) == 1:
        return exact[0]
    ql = qs.lower()
    cands = [
        i
        for i, w in enumerate(workouts)
        if ql in " ".join(str(w.get(k) or "") for k in ("id", "focus", "title", "time")).lower()
    ]
    if not cands:
        lines = [f"'{q}' 와 일치하는 운동이 {dt} 에 없습니다. 이 날 운동 목록:"]
        lines += ["  - " + workout_label(w) for w in workouts]
        raise UserError("\n".join(lines))
    if len(cands) == 1:
        return cands[0]
    planned = [i for i in cands if workouts[i].get("status") == "planned"]
    if len(planned) == 1:
        idx = planned[0]
        print(
            f"후보 {len(cands)}건 중 예정 상태 1건을 선택: {workout_label(workouts[idx])}",
            file=sys.stderr,
        )
        return idx
    lines = [
        f"'{q}' 가 {len(cands)}건과 일치해 하나로 정할 수 없습니다. 더 구체적으로 쓰거나 id를 주세요:"
    ]
    lines += [f"  - {workout_label(workouts[i])}" for i in cands]
    raise UserError("\n".join(lines))


def cmd_complete_workout(a):
    dt = validate_date(a.date)
    q = require_text(a.match, "--match")
    now = now_kst()
    doc = fetch_doc()
    before_data, days = decode_doc(doc)
    meals, workouts = day_lists(days, dt)
    if not workouts:
        raise UserError(f"{dt} 에는 운동 기록이 없습니다.")

    idx = match_workout(workouts, q, dt)
    before = workouts[idx]
    after = dict(before)
    changes = []

    if after.get("status") != "done":
        changes.append(f"status: {before.get('status') or '(없음)'} → done")
        after["status"] = "done"
    if a.detail is not None:
        detail = a.detail.strip()
        err = validate_detail(detail, after.get("focus", ""), after.get("title", ""))
        if err:
            raise UserError(f"--detail 형식 오류: {err}")
        if detail != str(before.get("detail") or ""):
            changes.append(f"detail: {before.get('detail')!r} → {detail!r}")
            after["detail"] = detail
    if a.kcal is not None:
        kcal = parse_number(a.kcal, "--kcal", integer=True)
        old = before.get("burnedKcal")
        if old is None or num_or_zero(old) != kcal:
            changes.append(f"burnedKcal: {old!r} → {kcal}")
            after["burnedKcal"] = kcal

    if not changes and before.get("updatedAt"):
        print(f"변경 없음 · {dt} · {workout_label(before)} 는 이미 완료 상태이고 바꿀 값이 없습니다. 커밋하지 않았습니다.")
        return 0
    if not before.get("updatedAt"):
        changes.append("updatedAt: (없음) → 지금")
    after["updatedAt"] = kst_iso(now)

    new_workouts = list(workouts)
    new_workouts[idx] = after
    body = build_commit_body(doc["updateTime"], dt, "workouts", new_workouts, now)

    print(f"{'[DRY RUN] ' if a.dry_run else ''}complete-workout · {dt} · match {q!r}")
    print(f"대상   {workout_label(before)}")
    print("변경   " + "\n       ".join(changes))
    print_doc_context(doc, dt, "workouts")
    print_entry("변경 후 항목", after)
    print(f"요약(전)       {summarize_day(dt, meals, workouts)}")
    print(f"요약(후, 예상) {summarize_day(dt, meals, new_workouts)}")

    if a.dry_run:
        print("[DRY RUN] Firestore에 쓰지 않았습니다. 실제로 반영하려면 --dry-run 없이 다시 실행하세요.")
        return 0

    res = commit(body)
    wr = (res.get("writeResults") or [{}])[0]
    print(f"커밋 완료 · updateTime {wr.get('updateTime')} · commitTime {res.get('commitTime')}")

    after_doc = fetch_doc()
    after_data, after_days = decode_doc(after_doc)
    ok, msgs, meals2, workouts2 = reparse_tail(
        after_data, after_days, dt, "workouts", after, workouts, False
    )
    other_ok, other_msg = check_other_days(before_data, after_data, dt, "workouts")
    for m in msgs:
        print(f"검증   {m}")
    print(f"검증   {other_msg}")
    print(f"요약(재조회)   {summarize_day(dt, meals2, workouts2)}")
    print(f"문서 updateTime {after_doc.get('updateTime')}")
    return 0 if (ok and other_ok) else 1


# ---------------------------------------------------------------------------
# add-workout
# ---------------------------------------------------------------------------
def cmd_add_workout(a):
    dt = validate_date(a.date)
    time_s = require_text(a.time, "--time")
    focus = require_text(a.focus, "--focus")
    title = require_text(a.title, "--title")
    plan = (a.plan or "").strip()
    detail = (a.detail or "").strip()
    err = validate_detail(detail, focus, title)
    if err:
        raise UserError(f"--detail 형식 오류: {err}")
    status = a.status
    burned = parse_number(a.kcal, "--kcal", integer=True) if a.kcal is not None else None

    now = now_kst()
    doc = fetch_doc()
    before_data, days = decode_doc(doc)
    meals, workouts = day_lists(days, dt)

    wid = next_id("w", dt, workouts)
    entry = {
        "id": wid,
        "time": time_s,
        "focus": focus,
        "title": title,
        "plan": plan,
        "detail": detail,
        "burnedKcal": burned,
        "status": status,
        "updatedAt": kst_iso(now),
    }
    new_workouts = workouts + [entry]
    body = build_commit_body(doc["updateTime"], dt, "workouts", new_workouts, now)

    print(f"{'[DRY RUN] ' if a.dry_run else ''}add-workout · {dt} · {time_s} · {focus} · {title} [{STATUS_LABEL[status]}]")
    print_doc_context(doc, dt, "workouts")
    print_entry("추가할 항목", entry)
    print(f"요약(전)       {summarize_day(dt, meals, workouts)}")
    print(f"요약(후, 예상) {summarize_day(dt, meals, new_workouts)}")

    if a.dry_run:
        print("[DRY RUN] Firestore에 쓰지 않았습니다. 실제로 반영하려면 --dry-run 없이 다시 실행하세요.")
        return 0

    res = commit(body)
    wr = (res.get("writeResults") or [{}])[0]
    print(f"커밋 완료 · updateTime {wr.get('updateTime')} · commitTime {res.get('commitTime')}")

    after_doc = fetch_doc()
    after_data, after_days = decode_doc(after_doc)
    ok, msgs, meals2, workouts2 = reparse_tail(
        after_data, after_days, dt, "workouts", entry, workouts, True
    )
    other_ok, other_msg = check_other_days(before_data, after_data, dt, "workouts")
    for m in msgs:
        print(f"검증   {m}")
    print(f"검증   {other_msg}")
    print(f"요약(재조회)   {summarize_day(dt, meals2, workouts2)}")
    print(f"문서 updateTime {after_doc.get('updateTime')}")
    return 0 if (ok and other_ok) else 1


# ---------------------------------------------------------------------------
# delete-meal / delete-workout
# ---------------------------------------------------------------------------
MEAL_MATCH_FIELDS = ("id", "name", "meal", "time")
WORKOUT_MATCH_FIELDS = ("id", "focus", "title", "time")


def match_one_strict(items, q, dt, kind, fields, label_fn):
    """삭제용 엄격 매칭.

    id 완전 일치가 정확히 1건이면 그것, 아니면 id/지정 필드 부분일치. 정확히 1건일 때만
    인덱스를 반환하고, 0건이거나 2건 이상이면 후보 목록을 담아 UserError(exit 2)를 낸다.
    (complete-workout 처럼 '예정 1건'을 골라 추측하지 않는다.)
    """
    qs = q.strip()
    exact = [i for i, it in enumerate(items) if str(it.get("id") or "") == qs]
    if len(exact) == 1:
        return exact[0]
    if exact:
        cands = exact
    else:
        ql = qs.lower()
        cands = [
            i
            for i, it in enumerate(items)
            if ql in " ".join(str(it.get(k) or "") for k in fields).lower()
        ]
    if not cands:
        lines = [f"'{q}' 와 일치하는 {kind} 기록이 {dt} 에 없습니다. 삭제하지 않았습니다. 이 날 {kind} 목록:"]
        lines += [f"  - {label_fn(it)}" for it in items] or ["  (없음)"]
        raise UserError("\n".join(lines))
    if len(cands) == 1:
        return cands[0]
    lines = [
        f"'{q}' 가 {kind} {len(cands)}건과 일치해 하나로 정할 수 없습니다. 삭제하지 않았습니다. "
        "더 구체적으로 쓰거나 id를 주세요:"
    ]
    lines += [f"  - {label_fn(items[i])}" for i in cands]
    raise UserError("\n".join(lines))


def verify_delete(after_days, dt, field, target, new_items, other_before, other_field):
    """삭제 커밋 후 재조회 검증: 배열 -1건 · 대상 id 미존재 · 나머지 유지 · 같은 날 다른 배열 유지."""
    msgs = []
    ok = True
    meals, workouts = day_lists(after_days, dt)
    items = meals if field == "meals" else workouts
    other = workouts if field == "meals" else meals

    if len(items) != len(new_items):
        ok = False
        msgs.append(f"✗ 재조회 {field} 건수가 {len(items)}건 (기대 {len(new_items)}건)")
    else:
        msgs.append(f"✓ {field} 건수 {len(new_items) + 1} → {len(items)} (-1건)")

    tid = str(target.get("id") or "")
    if tid:
        same_id = [it for it in items if str(it.get("id") or "") == tid]
        if same_id:
            ok = False
            msgs.append(f"✗ 삭제 대상 id {tid} 가 재조회에 {len(same_id)}건 남아 있습니다")
        else:
            msgs.append(f"✓ 삭제 대상 id {tid} 미존재 확인")
    elif target in items:
        ok = False
        msgs.append("✗ 삭제 대상 항목이 내용 기준으로 아직 남아 있습니다")
    else:
        msgs.append("✓ 삭제 대상 항목(내용 기준) 미존재 확인")

    if items == new_items:
        msgs.append("✓ 나머지 항목 그대로 유지")
    else:
        ok = False
        msgs.append("✗ 나머지 항목이 기대와 다릅니다")

    if other == other_before:
        msgs.append(f"✓ 같은 날 {other_field} 유지")
    else:
        ok = False
        msgs.append(f"✗ 같은 날 {other_field} 가 변했습니다")
    return ok, msgs, meals, workouts


def run_delete(a, dt, field, kind, q, fields, label_fn):
    now = now_kst()
    doc = fetch_doc()
    before_data, days = decode_doc(doc)
    meals, workouts = day_lists(days, dt)
    items = meals if field == "meals" else workouts
    other_before = workouts if field == "meals" else meals
    other_field = "workouts" if field == "meals" else "meals"

    if not items:
        raise UserError(f"{dt} 에는 {kind} 기록이 없습니다. (매칭 후보 0건)")

    idx = match_one_strict(items, q, dt, kind, fields, label_fn)
    target = items[idx]
    new_items = [it for i, it in enumerate(items) if i != idx]
    body = build_commit_body(doc["updateTime"], dt, field, new_items, now)

    if field == "meals":
        after_meals, after_workouts = new_items, workouts
    else:
        after_meals, after_workouts = meals, new_items

    print(f"{'[DRY RUN] ' if a.dry_run else ''}{a.cmd} · {dt} · match {q!r}")
    print(f"대상   {label_fn(target)}")
    print_doc_context(doc, dt, field)
    print_entry("삭제할 항목", target)
    print(f"일치   {kind} {len(items)}건 중 1건 (배열 {len(items)} → {len(new_items)}건)")
    print(f"요약(전)       {summarize_day(dt, meals, workouts)}")
    print(f"요약(후, 예상) {summarize_day(dt, after_meals, after_workouts)}")

    if a.dry_run:
        print("[DRY RUN] Firestore에 쓰지 않았습니다. 실제로 삭제하려면 --dry-run 없이 다시 실행하세요.")
        return 0

    res = commit(body)
    wr = (res.get("writeResults") or [{}])[0]
    print(f"커밋 완료 · updateTime {wr.get('updateTime')} · commitTime {res.get('commitTime')}")

    after_doc = fetch_doc()
    after_data, after_days = decode_doc(after_doc)
    ok, msgs, meals2, workouts2 = verify_delete(
        after_days, dt, field, target, new_items, other_before, other_field
    )
    other_ok, other_msg = check_other_days(before_data, after_data, dt, field)
    for m in msgs:
        print(f"검증   {m}")
    print(f"검증   {other_msg}")
    print(f"요약(재조회)   {summarize_day(dt, meals2, workouts2)}")
    print(f"문서 updateTime {after_doc.get('updateTime')}")
    return 0 if (ok and other_ok) else 1


def cmd_delete_meal(a):
    dt = validate_date(a.date)
    q = require_text(a.match, "--match")
    return run_delete(a, dt, "meals", "식단", q, MEAL_MATCH_FIELDS, meal_label)


def cmd_delete_workout(a):
    dt = validate_date(a.date)
    q = require_text(a.match, "--match")
    return run_delete(a, dt, "workouts", "운동", q, WORKOUT_MATCH_FIELDS, workout_label)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def add_user_arg(parser, is_root=False):
    """--user 옵션을 메인 파서·각 서브커맨드 양쪽에서 받는다(뒤에 쓰면 앞의 값을 덮어씀).
    서브커맨드 쪽은 default=SUPPRESS라서 안 주면 메인 파서에서 읽은 값을 그대로 둔다."""
    parser.add_argument(
        "--user",
        "-u",
        default=None if is_root else argparse.SUPPRESS,
        help="대상 닉네임 (기본: $%s, 없으면 %s)" % (USER_ENV, DEFAULT_USER),
    )


def build_parser():
    p = argparse.ArgumentParser(
        prog="fitness_quick.py",
        description="득근득근(Firestore fitness_users/<닉네임>) 빠른 입력 — add-meal / complete-workout / add-workout / delete-meal / delete-workout",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "--user/-u 는 서브커맨드 앞뒤 어디에나 둘 수 있습니다.\n"
            "예) fitness_quick.py --user 성학 add-meal --date 2026-12-23 --meal 점심 --time 12:10 \\\n"
            "      --name '김치찌개' --amount '1인분' --kcal 480 --carbs 40 --protein 28 --fat 22 --sugar 6 --dry-run"
        ),
    )
    add_user_arg(p, is_root=True)
    sub = p.add_subparsers(dest="cmd", required=True)

    m = sub.add_parser("add-meal", help="그날 meals에 식단 1건 추가")
    m.add_argument("--date", required=True, help="YYYY-MM-DD")
    m.add_argument("--meal", required=True, help="아침|점심|저녁|간식")
    m.add_argument("--time", required=True, help="HH:MM (24시간)")
    m.add_argument("--name", required=True)
    m.add_argument("--amount", default="")
    m.add_argument("--kcal", required=True)
    m.add_argument("--carbs", default=None)
    m.add_argument("--protein", default=None)
    m.add_argument("--fat", default=None)
    m.add_argument("--sugar", default=None)
    m.add_argument("--note", default=None)
    m.add_argument("--dry-run", action="store_true", help="조회만 하고 쓰지 않음")
    add_user_arg(m)
    m.set_defaults(func=cmd_add_meal)

    c = sub.add_parser("complete-workout", help="그날 운동 1건을 완료 처리(done)하고 detail/burnedKcal를 갱신")
    c.add_argument("--date", required=True, help="YYYY-MM-DD")
    c.add_argument("--match", required=True, help="운동 id 또는 focus/title 일부")
    c.add_argument("--detail", default=None)
    c.add_argument("--kcal", default=None, help="소모 칼로리(burnedKcal)")
    c.add_argument("--dry-run", action="store_true", help="조회만 하고 쓰지 않음")
    add_user_arg(c)
    c.set_defaults(func=cmd_complete_workout)

    w = sub.add_parser("add-workout", help="그날 workouts에 운동 1건 추가")
    w.add_argument("--date", required=True, help="YYYY-MM-DD")
    w.add_argument("--time", required=True, help="HH:MM 또는 HH:MM~HH:MM, 새벽/아침/점심/저녁/야간")
    w.add_argument("--focus", required=True, help="예: 가슴, 등, 하체, 어깨, 유산소")
    w.add_argument("--title", required=True)
    w.add_argument("--plan", default="")
    w.add_argument("--detail", default="")
    w.add_argument("--kcal", default=None, help="소모 칼로리(burnedKcal)")
    w.add_argument("--status", choices=("planned", "done"), default="done")
    w.add_argument("--dry-run", action="store_true", help="조회만 하고 쓰지 않음")
    add_user_arg(w)
    w.set_defaults(func=cmd_add_workout)

    dm = sub.add_parser("delete-meal", help="그날 식단 1건 삭제 (id 완전 일치 또는 name/meal/time 부분일치가 정확히 1건일 때만)")
    dm.add_argument("--date", required=True, help="YYYY-MM-DD")
    dm.add_argument("--match", required=True, help="식단 id 또는 name/meal/time 일부 (정확히 1건 일치해야 삭제)")
    dm.add_argument("--dry-run", action="store_true", help="조회만 하고 쓰지 않음")
    add_user_arg(dm)
    dm.set_defaults(func=cmd_delete_meal)

    dw = sub.add_parser("delete-workout", help="그날 운동 1건 삭제 (id 완전 일치 또는 focus/title/time 부분일치가 정확히 1건일 때만)")
    dw.add_argument("--date", required=True, help="YYYY-MM-DD")
    dw.add_argument("--match", required=True, help="운동 id 또는 focus/title/time 일부 (정확히 1건 일치해야 삭제)")
    dw.add_argument("--dry-run", action="store_true", help="조회만 하고 쓰지 않음")
    add_user_arg(dw)
    dw.set_defaults(func=cmd_delete_workout)

    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        set_user(args.user or os.environ.get(USER_ENV) or DEFAULT_USER)
        return args.func(args)
    except UserError as e:
        print(f"오류: {e}", file=sys.stderr)
        return 2
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        print(f"오류: Firestore HTTP {e.code} — {body[:1200]}", file=sys.stderr)
        if e.code == 409 or "FAILED_PRECONDITION" in body:
            print(
                "힌트: currentDocument.updateTime 선조건 불일치 — 그사이 문서가 바뀌었습니다. 다시 실행해 최신 문서로 적용하세요.",
                file=sys.stderr,
            )
        elif e.code == 404:
            print(
                f"힌트: fitness_users/{USER_ID} 문서가 없습니다. 앱에서 ?user={USER_ID} 로 먼저 가입(닉네임+PIN)했는지, "
                "--user 닉네임이 앱의 userId와 같은지 확인하세요.",
                file=sys.stderr,
            )
        return 3
    except urllib.error.URLError as e:
        print(f"오류: 네트워크 요청 실패 — {e.reason}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())
