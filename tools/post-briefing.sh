#!/bin/sh
# ============================================================
# 현아님 비서실 · 아침 브리핑 등록/조회
#
#   tools/post-briefing.sh 2026-12-03 briefings/2026-12-03.md
#   tools/post-briefing.sh 2026-12-03 -            (표준입력으로 본문 받기)
#   cat 2026-12-03.md | tools/post-briefing.sh 2026-12-03
#   tools/post-briefing.sh list                    등록된 날짜 보기
#   tools/post-briefing.sh show 2026-12-03         저장된 본문 앞부분 보기
#
# 저장 위치는 Supabase `memos` 테이블의 예약 행(title = __briefing__YYYY-MM-DD,
# author = 오이)이다. 사이트의 ☀️ 아침 브리핑 탭이 이 행들을 날짜별로 읽고,
# 메모 탭에서는 숨긴다. 같은 날짜를 다시 올리면 새 행을 만들지 않고 덮어쓴다.
#
# 본문은 Markdown-lite로 쓴다: ##/###/#### 제목, - 불릿, 1. 번호, > 인용,
# **굵게**, `코드`, [텍스트](https://...) 링크, 빈 줄 단락.
# ============================================================
set -u
PYCODE=$(cat <<'PY'
import json
import os
import re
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
PREFIX = "__briefing__"
AUTHOR = "오이"
HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": "Bearer " + SUPABASE_KEY,
    "Content-Type": "application/json",
    "Accept": "application/json",
}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def api(method, path, body=None, prefer=None):
    headers = dict(HEADERS)
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(SUPABASE_URL + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw) if raw.strip() else None


def die(msg):
    print(msg, file=sys.stderr)
    sys.exit(2)


def find_row(date_str):
    q = "/rest/v1/memos?" + urllib.parse.urlencode(
        {"select": "id,title,updated_at", "title": "eq." + PREFIX + date_str, "limit": "1"}
    )
    rows = api("GET", q) or []
    return rows[0] if rows else None


def read_body(arg):
    if arg == "-" or arg is None:
        return sys.stdin.read()
    if not os.path.exists(arg):
        die("본문 파일을 찾을 수 없습니다: %s" % arg)
    with open(arg, "r", encoding="utf-8") as fh:
        return fh.read()


def cmd_list():
    q = "/rest/v1/memos?" + urllib.parse.urlencode(
        {"select": "title,updated_at", "title": "like." + PREFIX + "%", "order": "title.desc"}
    )
    rows = api("GET", q) or []
    if not rows:
        print("아직 등록된 브리핑이 없습니다.")
        return
    print("등록된 아침 브리핑 %d건" % len(rows))
    for r in rows:
        title = r.get("title") or ""
        print("  %-12s  마지막 갱신 %s" % (title[len(PREFIX):], r.get("updated_at")))


def cmd_show(date_str):
    q = "/rest/v1/memos?" + urllib.parse.urlencode(
        {"select": "body,updated_at", "title": "eq." + PREFIX + date_str, "limit": "1"}
    )
    rows = api("GET", q) or []
    if not rows:
        die("%s 브리핑이 없습니다." % date_str)
    body = rows[0].get("body") or ""
    print("__briefing__%s · 마지막 갱신 %s · %d자" % (date_str, rows[0].get("updated_at"), len(body)))
    print("-" * 60)
    print(body[:1200] + ("\n… (이하 생략)" if len(body) > 1200 else ""))


def cmd_save(date_str, source):
    body = read_body(source).strip()
    if not body:
        die("본문이 비어 있습니다.")
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    row = find_row(date_str)
    if row:
        api(
            "PATCH",
            "/rest/v1/memos?" + urllib.parse.urlencode({"id": "eq." + row["id"]}),
            {"body": body, "author": AUTHOR, "updated_at": now},
            prefer="return=minimal",
        )
        verb = "덮어썼습니다"
    else:
        api(
            "POST",
            "/rest/v1/memos",
            {"title": PREFIX + date_str, "body": body, "author": AUTHOR},
            prefer="return=minimal",
        )
        verb = "새로 등록했습니다"
    print("%s 브리핑을 %s (%s · %d자)" % (date_str, verb, now, len(body)))


args = sys.argv[1:]
if not args:
    die("사용법: tools/post-briefing.sh <YYYY-MM-DD> <본문파일|->  |  list  |  show <YYYY-MM-DD>")

if args[0] in ("list", "ls"):
    cmd_list()
elif args[0] in ("show", "view"):
    if len(args) < 2 or not DATE_RE.match(args[1]):
        die("사용법: tools/post-briefing.sh show <YYYY-MM-DD>")
    cmd_show(args[1])
else:
    if not DATE_RE.match(args[0]):
        die("날짜는 YYYY-MM-DD 형식이어야 합니다: %s" % args[0])
    cmd_save(args[0], args[1] if len(args) > 1 else "-")
PY
)
exec python3 -c "$PYCODE" "$@"
