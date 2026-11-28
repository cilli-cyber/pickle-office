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
| 비서현황 | 온라인/대기/오프라인, 최근 확인 시각, 역할, 감시 주기 |
| 메모 | 공유 메모 추가·수정·삭제 |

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
watch_draft/    감시용 스케줄 초안
```
