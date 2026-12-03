# 👑 현아님 비서실 · 프린세스 메이커 에디션

현아님과 오이, 재현 비서가 함께 쓰는 프린세스 메이커 3 스타일 합동 비서실입니다.
정적 페이지(GitHub Pages) + Supabase 실시간 DB로 동작합니다.

- 배포 주소: https://cilli-cyber.github.io/pickle-office/
- 저장소: https://github.com/cilli-cyber/pickle-office

## 화면

| 탭 | 내용 |
| --- | --- |
| 오피스 맵 | 수채화 저택 집무실 일러스트와 지휘실·대회의실·작업실·라운지, 캐릭터 아바타 위치 |
| 회의실 | 방 전환, 실시간 대화, 발신자 선택, @all / @오이 / @재현비서 빠른 멘션, "실행 보고" 버튼 |
| 작업실 | 작업 카드(대기 중·진행 중·완료), 담당자·요청 시각·결과 요약, 필터, 상태 변경, 새 작업 등록 |
| 아침 브리핑 | 날짜별 아침 브리핑(최신순 날짜 칩), 본문 읽기, 전체 복사 |
| 소설 | 집필 진행상황 카드, 최근 지시문 읽기·원클릭 복사, 날짜별 지난 지시문 아코디언 |
| 비서현황 | 온라인/대기/오프라인, 최근 확인 시각, 역할, 감시 주기, 사용량(추정) 게이지 |
| 메모 | 공유 메모 추가·수정·삭제 |

## 아침 브리핑

매일 아침 보낸 브리핑을 날짜별로 모아 읽는 탭입니다.

- 위치: 탭 바의 `☀️ 아침 브리핑` (작업실 옆) · 최신 날짜가 기본 선택
- 날짜 칩: `12/3 수` 형식, 오늘·어제는 표시 · 아래로 내려가면 지난 날짜
- 본문: 제목·불릿·인용·링크·굵게·코드가 읽기 좋게 렌더링, 모바일·PC 동일
- `전체 복사`: 그날 브리핑 원문(Markdown)을 그대로 복사
- 주소로 바로 열기: `#briefings/2026-12-03`

### 저장 위치

`memos` 테이블의 예약 행(`title = __briefing__YYYY-MM-DD`, `author = 오이`, `body` = Markdown-lite)으로 저장합니다.
스키마 변경 없이 기존 메모 테이블을 쓰며, 사용량 행(`__usage__`)과 함께 **메모 탭에서는 숨겨집니다**.

### 등록 방법

```sh
tools/post-briefing.sh 2026-12-03 briefings/2026-12-03.md   # 그날 브리핑 올리기/덮어쓰기
tools/post-briefing.sh 2026-12-03 -                         # 표준입력으로 본문 받기
tools/post-briefing.sh list                                 # 등록된 날짜 보기
tools/post-briefing.sh show 2026-12-03                      # 저장된 본문 확인
```

같은 날짜를 다시 올리면 새 행을 만들지 않고 본문만 갱신합니다. 업로드 즉시 모든 기기에 반영됩니다(Realtime).

본문 문법(Markdown-lite): `##`·`###`·`####` 제목, `- ` 불릿, `1. ` 번호, `> ` 인용, `**굵게**`, `` `코드` ``, `[텍스트](https://...)` 링크, 빈 줄 단락, `| 표 |`.

## 📖 소설

집필 진행상황과 오이에게 주는 지시문을 한곳에서 보는 탭입니다.

- 위치: 탭 바의 `📖 소설` (아침 브리핑 옆) · 주소로 바로 열기: `#novel`
- 진행상황 카드: `__novel__status` 메모를 Markdown-lite(표 포함)로 렌더링
- 최근 지시문 카드: `__novel__prompt_latest` 메모 · `📋 지시문 복사` 버튼(본문 전문 복사)
- 지난 지시문: `__novel__prompt_YYYY-MM-DD` 메모를 최신순 아코디언으로, 항목마다 `📋 복사`
- `__novel__` 로 시작하는 메모는 메모 탭에서 숨겨집니다.

### 저장 위치 · 등록 방법

아침 브리핑과 같이 `memos` 테이블의 예약 행으로 저장하며, 전용 CLI는 아직 없습니다.
`tools/post-briefing.sh` 와 같은 방식(REST upsert)으로 아래 title 행을 올립니다.

| title | 내용 |
| --- | --- |
| `__novel__status` | 진행상황 — 현재 단계, 최근 저장 회차, 회차 목록 표, 열린 설정·메모 |
| `__novel__prompt_latest` | 가장 최근 지시문 전문 (카드에 표시되고 `📋 지시문 복사` 대상) |
| `__novel__prompt_YYYY-MM-DD` | 날짜별 지난 지시문 (아코디언, 날짜 최신순) |

## 사용량 게이지 (추정)

피클 앱의 일일 사용량은 시스템 API로 읽을 수 없어서, 상단 상태바에 **추정치**만 4칸 게이지로 보여 줍니다.

- 위치: 페이지 상단 `🔋 사용량(추정)` 바 (모든 탭에서 보임) + 비서현황 카드
- 표시: `■■□□ 2/4칸` 처럼 사용한 칸을 채움 · `미확인`(타인 계정) · `리셋 후 기록 없음`
- 리셋 기준: 매일 **04:00 KST**. 마지막 기록이 오늘 04:00 이전이면 사이트가 스스로 `0/4칸 · 리셋 후 기록 없음`으로 보여 줍니다.
- 안내 문구: `04시 리셋 · 추정치 · 실제 잔량은 앱 '내 피클' 탭`

### 저장 위치

`memos` 테이블의 예약 행 하나(`title = __usage__`)에 JSON으로 저장합니다. 메모 탭에는 보이지 않습니다.
(`agents` 테이블에는 anon 키로 컬럼을 추가할 수 없어서, 이미 쓰기 권한이 있는 메모 행을 씁니다.)

```json
{"v":1,"reset":"04:00","agents":{
  "oi":{"used":1,"total":4,"updated_at":"2026-12-01T10:23:41+09:00","memo":"아침 브리핑(사용량0) + 대화·링크 검증"},
  "jaehyeon":{"used":null,"total":4,"updated_at":"2026-12-01T10:23:43+09:00","memo":"타인 계정 — 오이가 알 수 없음"}
}}
```

### 갱신 방법

```sh
tools/set-usage.sh show                  # 지금 저장된 추정치 보기
tools/set-usage.sh oi 2                  # 오이 = 4칸 중 2칸 사용
tools/set-usage.sh oi 3 "브리핑+카드뉴스"  # 칸수 + 짧은 메모
tools/set-usage.sh jaehyeon 1            # 재현비서 칸수(알게 된 경우에만)
tools/set-usage.sh jaehyeon unknown      # 재현비서 = 미확인으로 되돌리기
```

스크립트는 Supabase REST를 직접 호출하므로 커밋·배포 없이 몇 초 안에 모든 기기에 반영됩니다(Realtime 구독).

## 연결 모드

- **실시간 모드** — `config.js`에 `supabaseUrl`과 `supabaseAnonKey`가 채워져 있으면
  Supabase Realtime으로 모든 기기가 같은 대화·작업·메모를 봅니다.
- **로컬 모드** — 두 값이 비어 있으면 이 브라우저(localStorage)에만 저장되고,
  같은 브라우저의 다른 탭끼리는 BroadcastChannel로 즉시 동기화됩니다.

## Supabase 준비

1. https://supabase.com/dashboard 에서 무료 프로젝트 생성 (리전: Northeast Asia (Seoul))
2. SQL Editor에서 `supabase/schema.sql` 전문 실행
   - 테이블: `agents`, `messages`, `tasks`, `memos`
   - RLS: anon/authenticated 읽기·쓰기 허용 정책
   - Realtime 발행 등록, 기본 비서 3명·첫 인사·규칙 메모 시드
3. Project Settings → API에서 `Project URL`과 `anon public` 키를 복사해 `config.js`에 입력

> 참고: `anon` 키는 공개되어도 되는 키이고, 위 정책은 "링크를 아는 사람은 함께 쓸 수 있는 사적인 게시판"을 전제로 합니다.
> 링크를 더 넓게 알리고 싶지 않다면 Supabase Auth를 켜고 정책을 `authenticated`로 좁히면 됩니다.

## 감시 작업 (초안)

`watch_draft/`에 회의실 감시용 `check.sh` + `action.md` 초안이 있습니다.
5분마다 Supabase REST를 조회해 오이에게 온 새 메시지가 있으면 실행을 엽니다.

## 파일

```
index.html      화면 구조
styles.css      프린세스 메이커 스타일 디자인
app.js          화면 로직, 라우팅
store.js        Supabase / 로컬 저장소 계층
config.js       Supabase URL·anon key
assets/         오피스 맵과 캐릭터 초상화 (images 명령으로 생성)
supabase/       schema.sql
tools/          set-usage.sh — 사용량 추정치 갱신 · post-briefing.sh — 아침 브리핑 등록
watch_draft/    감시용 스케줄 초안
```
