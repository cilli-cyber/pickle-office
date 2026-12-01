#!/bin/sh
# ============================================================
# 현아님 비서실 · 사용량 게이지(추정) 갱신
#
#   tools/set-usage.sh show                      현재 저장된 추정치 보기
#   tools/set-usage.sh oi 2                      오이 = 4칸 중 2칸 사용
#   tools/set-usage.sh oi 3 "브리핑+카드뉴스"     칸수와 함께 짧은 메모
#   tools/set-usage.sh jaehyeon 1                재현비서 = 1칸 (알게 된 경우에만)
#   tools/set-usage.sh jaehyeon unknown          재현비서 = 미확인으로 되돌리기
#
# 저장 위치는 Supabase `memos` 테이블의 예약 행(title = __usage__)이다.
# 사이트는 이 행의 body(JSON)를 읽어 상단 게이지와 비서현황 카드에 그린다.
# 04:00(KST)이 지나면 사이트가 자동으로 "0/4칸 · 리셋 후 기록 없음"으로 표시한다.
# ============================================================
set -u
exec python3 - "$@" <<'PY'
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

SUPABASE_URL = os.environ.get("PICKLE_OFFICE_URL", "https://ubeltjvkbdnqntyvnuaj.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get(
    "PICKLE_OFFICE_ANON_KEY",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InViZWx0anZrYmRucW50eXZudWFqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4Mjc0NDUsImV4cCI6MjExMTQwMzQ0NX0.TdlqoLddCc9FYymYPTDXDE5xIIzIrgIYUHsw_RQz_mU",
)
USAGE_TITLE = "__usage__"
TOTAL = 4
HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": "Bearer " + SUPABASE_KEY,
    "Content-Type": "application/json",
    "Accept": "application/json",
}


def api(method, path, body=None, prefer=None):
    headers = dict(HEADERS)
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(SUPABASE_URL + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw) if raw.strip() else None


def die(msg):
    print(msg, file=sys.stderr)
    sys.exit(2)


def find_row():
    q = "/rest/v1/memos?" + urllib.parse.urlencode(
        {"select": "id,title,body,updated_at", "title": "eq." + USAGE_TITLE, "limit": "1"}
    )
    rows = api("GET", q) or []
    return rows[0] if rows else None


def load_state(row):
    state = {"v": 1, "reset": "04:00", "agents": {}}
    if row and row.get("body"):
        try:
            parsed = json.loads(row["body"])
            if isinstance(parsed, dict):
                state.update(parsed)
                if not isinstance(state.get("agents"), dict):
                    state["agents"] = {}
        except Exception:
            pass
    state.setdefault("v", 1)
    state.setdefault("reset", "04:00")
    state.setdefault("agents", {})
    return state


def save(row, state):
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    if row:
        api(
            "PATCH",
            "/rest/v1/memos?" + urllib.parse.urlencode({"id": "eq." + row["id"]}),
            {"body": json.dumps(state, ensure_ascii=False), "updated_at": now},
            prefer="return=minimal",
        )
    else:
        api(
            "POST",
            "/rest/v1/memos",
            {"title": USAGE_TITLE, "author": "오이", "body": json.dumps(state, ensure_ascii=False)},
            prefer="return=representation",
        )
    return now


def line(agent_id, entry):
    total = int(entry.get("total") or TOTAL)
    used = entry.get("used")
    if used is None:
        gauge = "□" * total + "  미확인"
    else:
        used = max(0, min(total, int(used)))
        gauge = "■" * used + "□" * (total - used) + "  %d/%d칸" % (used, total)
    memo = entry.get("memo") or ""
    stamp = entry.get("updated_at") or "-"
    return "  %-10s %s%s  (%s)" % (agent_id, gauge, ("  " + memo) if memo else "", stamp)


def show():
    row = find_row()
    if not row:
        print("사용량 행이 아직 없습니다. tools/set-usage.sh oi 1 로 만들 수 있어요.")
        return
    state = load_state(row)
    print("저장된 사용량 추정치 (04:00 KST 리셋 기준)")
    for agent_id in sorted(state["agents"]):
        print(line(agent_id, state["agents"][agent_id] or {}))
    print("  행 id: %s · 마지막 갱신: %s" % (row["id"], row.get("updated_at")))


args = sys.argv[1:]

if not args or args[0] in ("show", "-s", "--show"):
    show()
    sys.exit(0)

if len(args) < 2:
    die("사용법: tools/set-usage.sh <에이전트id> <0-4|unknown> [\"메모\"]   (예: tools/set-usage.sh oi 2)")

agent_id = args[0]
value = args[1]
memo = args[2] if len(args) > 2 else ""

if value.lower() in ("unknown", "?", "미확인"):
    used = None
else:
    try:
        used = int(value)
    except ValueError:
        die("칸수는 0~%d 정수 또는 unknown 이어야 합니다: %s" % (TOTAL, value))
    if used < 0 or used > TOTAL:
        die("칸수는 0~%d 사이여야 합니다: %d" % (TOTAL, used))

row = find_row()
state = load_state(row)
before = state["agents"].get(agent_id) or {}
state["agents"][agent_id] = {
    "used": used,
    "total": int(before.get("total") or TOTAL),
    "updated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    "memo": memo or ("타인 계정 — 오이가 알 수 없음" if used is None else before.get("memo") or ""),
}
now = save(row, state)
print("사용량 추정치를 저장했습니다 (%s)" % now)
for aid in sorted(state["agents"]):
    print(line(aid, state["agents"][aid] or {}))
PY
