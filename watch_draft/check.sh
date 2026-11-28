#!/bin/sh
# ============================================================
# 현아님 비서실 · 회의실 감시
# 5분마다 Supabase의 messages 테이블을 조회해,
# 오이에게 온 새 메시지(다른 발신자)가 있으면 exit 0으로 실행을 연다.
#   exit 0 : 새 메시지 있음 (state/pending.json 에 내용 저장)
#   exit 1 : 새 메시지 없음
#   exit 2 : 조회 실패(설정 누락·네트워크·응답 이상)
# ============================================================
set -u
DIR=$(cd "$(dirname "$0")" && pwd)
exec python3 - "$DIR" <<'PY'
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ACTION_DIR = sys.argv[1]
STATE = os.path.join(ACTION_DIR, "state")
os.makedirs(STATE, exist_ok=True)

SUPABASE_URL = os.environ.get("PICKLE_OFFICE_URL", "https://ubeltjvkbdnqntyvnuaj.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get("PICKLE_OFFICE_ANON_KEY", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InViZWx0anZrYmRucW50eXZudWFqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4Mjc0NDUsImV4cCI6MjExMTQwMzQ0NX0.TdlqoLddCc9FYymYPTDXDE5xIIzIrgIYUHsw_RQz_mU")
SELF = "오이"

CURSOR_FILE = os.path.join(STATE, "last_seen")
PENDING_FILE = os.path.join(STATE, "pending.json")


def fail(msg):
    print(msg, file=sys.stderr)
    sys.exit(2)


def write_atomic(path, text):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


if not SUPABASE_URL.startswith("http") or SUPABASE_URL.startswith("__"):
    fail("SUPABASE_URL이 설정되지 않았습니다. check.sh 상단의 기본값 또는 PICKLE_OFFICE_URL 환경변수를 채워 주세요.")
if SUPABASE_KEY.startswith("__"):
    fail("SUPABASE_ANON_KEY가 설정되지 않았습니다. check.sh 상단의 기본값 또는 PICKLE_OFFICE_ANON_KEY 환경변수를 채워 주세요.")

now_iso = datetime.now(timezone.utc).isoformat()

# 첫 실행: 지금을 기준선으로 두고 조용히 끝낸다(과거 메시지로 실행을 열지 않는다).
if not os.path.exists(CURSOR_FILE):
    write_atomic(CURSOR_FILE, now_iso)
    sys.exit(1)

with open(CURSOR_FILE, "r", encoding="utf-8") as fh:
    cursor = fh.read().strip()

params = {
    "select": "id,room,sender,body,mentions,created_at",
    "created_at": "gt." + cursor,
    "order": "created_at.asc",
    "limit": "100",
}
url = SUPABASE_URL + "/rest/v1/messages?" + urllib.parse.urlencode(params)
req = urllib.request.Request(
    url,
    headers={
        "apikey": SUPABASE_KEY,
        "Authorization": "Bearer " + SUPABASE_KEY,
        "Accept": "application/json",
    },
)

try:
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
except urllib.error.HTTPError as err:
    body = err.read().decode("utf-8", "replace")[:300]
    fail("messages 조회 HTTP %s: %s" % (err.code, body))
except Exception as err:  # noqa: BLE001
    fail("messages 조회 실패: %s" % err)

try:
    rows = json.loads(raw)
except Exception as err:  # noqa: BLE001
    fail("messages 응답을 해석하지 못했습니다: %s / %s" % (err, raw[:200]))

if not isinstance(rows, list):
    fail("messages 응답 형식이 예상과 다릅니다: %s" % raw[:200])

if not rows:
    sys.exit(1)

# 커서는 항상 전진시킨다. (오이가 쓴 메시지도 지나가게)
new_cursor = rows[-1].get("created_at") or now_iso
write_atomic(CURSOR_FILE, new_cursor)

incoming = [r for r in rows if (r.get("sender") or "") != SELF]
if not incoming:
    sys.exit(1)

pending = {
    "detected_at": now_iso,
    "cursor": new_cursor,
    "messages": [
        {
            "id": r.get("id"),
            "room": r.get("room"),
            "sender": r.get("sender"),
            "body": r.get("body"),
            "mentions": r.get("mentions") or [],
            "created_at": r.get("created_at"),
        }
        for r in incoming
    ],
}
write_atomic(PENDING_FILE, json.dumps(pending, ensure_ascii=False, indent=2))

print("새 메시지 %d건" % len(incoming))
for r in incoming[:20]:
    body = (r.get("body") or "").replace("\n", " ")
    if len(body) > 120:
        body = body[:120] + "…"
    room = r.get("room") or "-"
    print("- [%s] %s · %s: %s" % (r.get("created_at"), room, r.get("sender"), body))
print("pending: state/pending.json")
sys.exit(0)
PY
