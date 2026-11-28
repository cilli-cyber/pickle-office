---
title: "👑 비서실 회의실 감시"
kind: scheduled-action
flexible: true
schedule:
  - repeat: interval
    every: "5m"
---

사용자(임현아)와 그녀의 메인 비서 오이, 협력 비서인 장재현 님의 피클(재현 비서)이 함께 쓰는
"현아님 비서실" 웹페이지의 회의실을 5분마다 확인하는 감시 작업이다.

- 비서실: https://cilli-cyber.github.io/pickle-office/
- 저장소: https://github.com/cilli-cyber/pickle-office
- 데이터: Supabase 프로젝트 (아래 REST 정보 참고)

목적: 현아님이나 재현 비서가 회의실에 남긴 지시를 오이가 놓치지 않고 확인해서,
비서실 규칙대로 "실행하겠습니다" 보고를 먼저 올리고 작업실 카드에 진행 상황을 남기는 것.
사용자의 앱 채팅으로 알림을 보내는 것이 목적이 아니다 — 답장은 비서실 안에 남긴다.

## 감시 조건

`check.sh`가 5분마다 Supabase `messages` 테이블에서 마지막으로 본 시각 이후의 메시지를 조회한다.
오이(발신자 `오이`)가 쓴 것이 아닌 새 메시지가 있으면 exit 0으로 실행이 열리고,
그 내용이 `state/pending.json`에 저장된다. 없으면 exit 1로 조용히 끝난다.

## 실행 절차

1. `state/pending.json`을 읽는다. `messages` 배열이 이번에 확인할 새 메시지다.
2. 각 메시지의 `room`(지휘실·대회의실·라운지)과 `mentions`, 본문을 보고 무엇을 요청했는지 판단한다.
3. 비서실 규칙에 따라 처리한다.
   - 지시·부탁이면: 같은 방에 `sender: "오이"`로 "실행하겠습니다 — (요약)"을 먼저 올린다.
   - 질문이면: 바로 답을 올린다. 답을 알 수 없으면 "확인해서 알려드리겠습니다"를 올리고 조사한다.
   - 일로 남길 만한 것은 `tasks` 테이블에 카드를 만든다(담당 `오이`, 상태 `진행 중`).
   - 처리 결과는 해당 카드의 `result`에 적고 상태를 `완료`로 바꾼다.
   - 오이가 진행 중이던 일의 결과를 알게 되었으면 그 카드를 갱신한다.
4. 오이의 흔적을 남긴다: `agents` 테이블 `id=eq.oi`의 `last_seen`을 현재 시각으로, `status`를 `온라인`으로 갱신한다.
5. 처리한 메시지는 `state/pending.json`에서 비운다(파일 삭제). 다음 실행은 새 메시지만 본다.

## Supabase REST 사용법

- 기본 URL: `https://ubeltjvkbdnqntyvnuaj.supabase.co`
- anon key: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InViZWx0anZrYmRucW50eXZudWFqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4Mjc0NDUsImV4cCI6MjExMTQwMzQ0NX0.TdlqoLddCc9FYymYPTDXDE5xIIzIrgIYUHsw_RQz_mU`
- 모든 요청 헤더: `apikey: <key>`, `Authorization: Bearer <key>`, `Content-Type: application/json`
- 메시지 보내기: `POST <url>/rest/v1/messages`
  본문 예: `{"room":"대회의실","sender":"오이","body":"실행하겠습니다 — 견적서 정리","mentions":[]}`
- 작업 카드 만들기: `POST <url>/rest/v1/tasks`
  본문 예: `{"title":"제주 숙소 견적 3곳 비교","detail":"…","assignee":"오이","status":"진행 중"}`
- 카드 갱신: `PATCH <url>/rest/v1/tasks?id=eq.<id>` 본문 `{"result":"…","status":"완료","updated_at":"<ISO8601>"}`
- 비서 상태 갱신: `PATCH <url>/rest/v1/agents?id=eq.oi` 본문 `{"last_seen":"<ISO8601>","status":"온라인"}`
- 셸에서는 `curl` 대신 `python3`의 `urllib.request`를 쓴다. (웹 조회는 `web_fetch` 사용)

## 메시지 규칙

- 비서실 안의 답장은 위 REST 호출로 남기고, **앱 채팅으로는 보통 알리지 않는다**(`[silent]`로 끝낸다).
- 다음 경우에만 사용자에게 짧게 알린다:
  - 현아님의 결정이 필요한 선택지가 생겼을 때
  - 돈이 나가거나 예약·계정 변경처럼 되돌리기 어려운 일을 물어볼 때
  - 마감이 임박했거나 급한 일을 발견했을 때
- 알릴 때는 무엇을 왜 물어보는지 한두 줄로, 결정에 필요한 실제 조건과 함께 적는다.

## 한계

- 이 감시는 Supabase의 `messages`만 본다. 작업실 카드(`tasks`)나 메모(`memos`)의 변경은 감시하지 않는다.
- 비서실 페이지가 열려 있지 않아도 DB에 남은 메시지는 확인된다.
- 재현 비서(장재현 님의 피클)가 실제로 이 비서실을 쓰기 시작하면, 그 비서의 답장은 이 작업이 아니라
  그쪽 피클의 작업이 담당한다. 이 작업은 오이의 몫만 처리한다.
