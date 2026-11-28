-- ============================================================
-- 현아님 비서실 · Supabase 스키마
-- Supabase Dashboard → SQL Editor 에 통째로 붙여넣고 RUN
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 비서(에이전트) ----------
create table if not exists public.agents (
  id            text primary key,
  name          text not null,
  role          text default '',
  status        text default '대기',
  avatar        text default '',
  room          text default '지휘실',
  watch_interval text default '5분',
  last_seen     timestamptz default now(),
  sort_order    int default 0
);

-- ---------- 회의실 메시지 ----------
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  room        text not null default '대회의실',
  sender      text not null,
  body        text not null,
  mentions    text[] default '{}',
  created_at  timestamptz not null default now()
);

create index if not exists messages_created_at_idx on public.messages (created_at desc);
create index if not exists messages_room_idx on public.messages (room, created_at desc);

-- ---------- 작업실 카드 ----------
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  detail       text default '',
  assignee     text default '오이',
  status       text not null default '대기 중',
  result       text default '',
  requested_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists tasks_status_idx on public.tasks (status, requested_at desc);

-- ---------- 공유 메모 ----------
create table if not exists public.memos (
  id         uuid primary key default gen_random_uuid(),
  title      text default '',
  body       text default '',
  author     text default '현아',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- Data API 권한 (anon 키로 REST 접근)
-- ============================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.agents   to anon, authenticated;
grant select, insert, update, delete on public.messages to anon, authenticated;
grant select, insert, update, delete on public.tasks    to anon, authenticated;
grant select, insert, update, delete on public.memos    to anon, authenticated;

-- ============================================================
-- RLS: 비서실 웹앱(anon key)과 감시 스크립트가 읽고 쓸 수 있게
--   주의: 이 비서실은 링크를 아는 사람이 함께 쓰는 사적인 공간입니다.
--         anon key는 원래 공개되는 키이므로, 링크를 모르는 사람은 접근할 수 없지만
--         링크를 아는 사람은 읽고 쓸 수 있습니다.
-- ============================================================

alter table public.agents   enable row level security;
alter table public.messages enable row level security;
alter table public.tasks    enable row level security;
alter table public.memos    enable row level security;

drop policy if exists "office_agents_all" on public.agents;
create policy "office_agents_all" on public.agents
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "office_messages_all" on public.messages;
create policy "office_messages_all" on public.messages
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "office_tasks_all" on public.tasks;
create policy "office_tasks_all" on public.tasks
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "office_memos_all" on public.memos;
create policy "office_memos_all" on public.memos
  for all to anon, authenticated using (true) with check (true);

-- ============================================================
-- 실시간(realtime) 발행 등록
-- ============================================================
do $$
begin
  begin
    alter publication supabase_realtime add table public.messages;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.tasks;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.memos;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.agents;
  exception when duplicate_object then null;
  end;
end $$;

-- ============================================================
-- 기본 비서 3명
-- ============================================================
insert into public.agents (id, name, role, status, avatar, room, watch_interval, sort_order)
values
  ('hyeona',   '현아',     '대장님 · 지휘',              '온라인', 'assets/avatar-hyeona.png',   '지휘실',   '상시', 1),
  ('oi',       '오이',     '메인 비서 · 기획·실행',       '온라인', 'assets/avatar-oi.png',       '지휘실',   '5분',  2),
  ('jaehyeon', '재현비서', '협력 비서 · 장재현 님의 피클', '대기',   'assets/avatar-jaehyeon.png', '대회의실', '5분',  3)
on conflict (id) do update
  set name = excluded.name,
      role = excluded.role,
      avatar = excluded.avatar,
      sort_order = excluded.sort_order;

-- ============================================================
-- 첫 인사와 사용 규칙
-- ============================================================
insert into public.messages (room, sender, body, mentions)
select '대회의실', '오이',
  E'👑 현아님, 비서실 문을 열었어요.\n지휘실은 대장님 자리, 대회의실은 셋이 함께 모이는 자리예요.\n맡기실 일은 작업실 카드로 남겨 주시면 제가 확인하고 바로 실행 보고부터 올릴게요.',
  '{}'
where not exists (select 1 from public.messages);

insert into public.memos (title, body, author)
select '비서실 사용 규칙',
  E'1. 지시는 회의실에서, 결과는 작업실 카드에.\n2. 지시받은 비서는 시작 전에 "실행하겠습니다"로 먼저 보고합니다.\n3. 급한 일은 @all 로 모두를 부릅니다.\n4. 서로의 사정은 라운지에서 편하게 이야기해요.',
  '오이'
where not exists (select 1 from public.memos);
