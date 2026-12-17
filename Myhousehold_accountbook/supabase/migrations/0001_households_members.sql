-- 우리집가계부 0001: 가계와 구성원
-- Supabase 대시보드 → SQL Editor에 이 파일 내용을 통째로 붙여넣고 Run.
-- 여러 번 실행해도 안전하도록 if not exists / or replace 를 쓴다.

-- ── 가계 ───────────────────────────────────────────
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default '우리집가계부',
  monthly_saving bigint not null default 1500000 check (monthly_saving >= 0), -- 원 단위 정수
  created_at timestamptz not null default now()
);

-- ── 구성원 (가계 1개에 여러 명) ─────────────────────
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  self_name text,                                     -- 본인 이름(내 계좌 간 이체 판별용). 설정에서 입력
  notify_time time not null default '22:00',          -- 정리 알림 시각(한국 시간)
  notify_enabled boolean not null default true,
  is_income_counted boolean not null default true,    -- 수입 집계 대상(본인)
  created_at timestamptz not null default now()
);

create index if not exists members_household_id_idx on public.members (household_id);

-- ── 내가 속한 가계 id (행 단위 보안에서 사용) ─────────
create or replace function public.my_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select household_id from public.members where user_id = auth.uid()
$$;

revoke all on function public.my_household_ids() from public, anon;
grant execute on function public.my_household_ids() to authenticated;

-- ── 행 단위 보안: 같은 가계 구성원만 보고 고칠 수 있다 ──
alter table public.households enable row level security;
alter table public.members enable row level security;

drop policy if exists households_select on public.households;
create policy households_select on public.households
  for select to authenticated
  using (id in (select public.my_household_ids()));

drop policy if exists households_update on public.households;
create policy households_update on public.households
  for update to authenticated
  using (id in (select public.my_household_ids()))
  with check (id in (select public.my_household_ids()));

drop policy if exists members_select on public.members;
create policy members_select on public.members
  for select to authenticated
  using (household_id in (select public.my_household_ids()));

-- 자기 행만 고칠 수 있고, 다른 가계로 옮길 수 없다.
drop policy if exists members_update_self on public.members;
create policy members_update_self on public.members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and household_id in (select public.my_household_ids())
  );

-- 가계·구성원 추가와 삭제는 화면에서 직접 하지 않는다(정책 없음 = 거부).
-- 첫 가계 생성은 아래 함수로만, 서버(비밀 키)에서만 호출한다.

-- ── 가계 주인의 첫 로그인: 가계 + 구성원 생성 ───────────
create or replace function public.bootstrap_owner_household(
  p_user_id uuid,
  p_email text,
  p_display_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_id uuid;
begin
  select household_id into v_household_id
  from public.members where user_id = p_user_id;

  if v_household_id is not null then
    return v_household_id;
  end if;

  insert into public.households default values
  returning id into v_household_id;

  -- 동시에 두 번 불려도 user_id unique 때문에 두 번째는 실패하고 통째로 되돌려진다.
  insert into public.members (household_id, user_id, email, display_name)
  values (v_household_id, p_user_id, p_email, p_display_name);

  return v_household_id;
end;
$$;

revoke all on function public.bootstrap_owner_household(uuid, text, text) from public, anon, authenticated;
grant execute on function public.bootstrap_owner_household(uuid, text, text) to service_role;
