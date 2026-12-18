-- 우리집가계부 0007: 기기 토큰 (PRD 9장, 10.3) — 2단계 첫 작업
-- 알림 수집 주소는 유효한 기기 토큰이 있을 때만 받는다.
-- 토큰 원래 값은 DB에 넣지 않는다. 화면에 한 번만 보여주고, DB에는 SHA-256 해시만 저장한다.
-- 여러 번 실행해도 안전하다. 0006 다음에 실행한다.

create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),   -- 기기 이름 (예: 내 폰)
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,                                         -- 마지막 수신 시각
  revoked_at timestamptz                                            -- 폐기한 시각 (null이면 사용 중)
);
create index if not exists device_tokens_household_idx on public.device_tokens (household_id, created_at desc);

alter table public.device_tokens enable row level security;

-- 보기: 같은 우리집 기기
drop policy if exists device_tokens_select on public.device_tokens;
create policy device_tokens_select on public.device_tokens
  for select to authenticated
  using (household_id in (select public.my_household_ids()));

-- 발급: 내 기기만
drop policy if exists device_tokens_insert_own on public.device_tokens;
create policy device_tokens_insert_own on public.device_tokens
  for insert to authenticated
  with check (
    household_id in (select public.my_household_ids())
    and member_id in (select m.id from public.members m where m.user_id = (select auth.uid()))
    and revoked_at is null
    and last_seen_at is null
  );

-- 폐기: 내 기기만, 한 번 폐기하면 되살리지 않는다
drop policy if exists device_tokens_revoke_own on public.device_tokens;
create policy device_tokens_revoke_own on public.device_tokens
  for update to authenticated
  using (member_id in (select m.id from public.members m where m.user_id = (select auth.uid())))
  with check (revoked_at is not null);

-- 칸 권한: 해시는 화면에서 읽을 수 없다. 고칠 수 있는 칸은 폐기 시각뿐. 지우기는 없음(기록 보존).
revoke all on public.device_tokens from anon, authenticated;
grant select (id, household_id, member_id, name, created_at, last_seen_at, revoked_at)
  on public.device_tokens to authenticated;
grant insert (household_id, member_id, name, token_hash) on public.device_tokens to authenticated;
grant update (revoked_at) on public.device_tokens to authenticated;
