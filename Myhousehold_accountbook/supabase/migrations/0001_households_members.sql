-- 우리집가계부 0001: 우리집과 구성원
-- Supabase 대시보드 → SQL Editor에 이 파일 내용을 통째로 붙여넣고 Run.
-- 여러 번 실행해도 안전하도록 if not exists / or replace 를 쓴다.

-- ── 우리집 ───────────────────────────────────────────
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default '우리집가계부',
  monthly_saving bigint not null default 1500000 check (monthly_saving >= 0), -- 원 단위 정수
  created_at timestamptz not null default now()
);

-- ── 구성원 (우리집 1개에 여러 명) ─────────────────────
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

-- ── 내가 속한 우리집 id (행 단위 보안에서 사용) ─────────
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

-- ── 행 단위 보안: 같은 우리집 구성원만 보고 고칠 수 있다 ──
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

-- 자기 행만 고칠 수 있고, 다른 우리집으로 옮길 수 없다.
drop policy if exists members_update_self on public.members;
create policy members_update_self on public.members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and household_id in (select public.my_household_ids())
  );

-- 우리집·구성원 추가와 삭제는 화면에서 직접 하지 않는다(정책 없음 = 거부).

-- ── 관리자 이메일 (1행) ──────────────────────────
-- 화면·API에서는 읽을 수도 고칠 수도 없다(정책 없음). SQL Editor에서만 넣는다.
create table if not exists public.app_owner (
  id boolean primary key default true check (id),
  owner_email text not null
);
alter table public.app_owner enable row level security;

-- 예전 버전에서 만든 함수 정리
drop function if exists public.bootstrap_owner_household(uuid, text, text);

-- ── 로그인 직후 호출: 내 우리집 id를 돌려준다 ──────────────
-- 이미 구성원이면 그 우리집, 아니고 '구글로 로그인한 관리자 이메일'이면 우리집을 새로 만든다.
-- 둘 다 아니면 null (등록되지 않은 계정).
create or replace function public.claim_household()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claims jsonb := auth.jwt();
  v_email text := lower(coalesce(v_claims ->> 'email', ''));
  v_household_id uuid;
begin
  if v_uid is null then
    return null;
  end if;

  select household_id into v_household_id
  from public.members where user_id = v_uid;
  if v_household_id is not null then
    return v_household_id;
  end if;

  if coalesce(v_claims -> 'app_metadata' ->> 'provider', '') <> 'google'
     or not exists (select 1 from public.app_owner where lower(owner_email) = v_email) then
    return null;
  end if;

  insert into public.households default values
  returning id into v_household_id;

  -- 동시에 두 번 불려도 user_id unique 때문에 두 번째는 실패하고 통째로 되돌려진다.
  insert into public.members (household_id, user_id, email, display_name)
  values (
    v_household_id,
    v_uid,
    v_email,
    coalesce(v_claims -> 'user_metadata' ->> 'full_name', v_claims -> 'user_metadata' ->> 'name')
  );

  return v_household_id;
end;
$$;

revoke all on function public.claim_household() from public, anon;
grant execute on function public.claim_household() to authenticated;

-- ── 테이블 권한 ────────────────────────────────────
-- 프로젝트 기본값에 기대지 않고 명시한다.
-- 1) 화면용 역할(anon, authenticated)의 권한을 모두 거둔다.
--    TRUNCATE는 행 단위 보안을 거치지 않으므로 반드시 막는다.
revoke all on public.households, public.members, public.app_owner from anon, authenticated;
-- 2) 로그인한 사용자에게 필요한 것만 준다. 실제로 어느 행을 보느냐는 행 단위 보안이 정한다.
--    고칠 수 있는 칸도 정해 둔다. 소속 우리집, 구글 계정, 수입 집계 대상 여부는 화면에서 못 바꾼다.
grant select, update (name, monthly_saving) on public.households to authenticated;
grant select, update (display_name, self_name, notify_time, notify_enabled) on public.members to authenticated;

-- 닉네임(display_name)은 1~20자
alter table public.members drop constraint if exists members_display_name_length;
alter table public.members add constraint members_display_name_length
  check (display_name is null or char_length(display_name) between 1 and 20);
-- app_owner 에는 아무 권한도 주지 않는다.

-- 관리자 이메일 넣기 (예시, 실제 값으로 바꿔 한 번 실행):
-- insert into public.app_owner (owner_email) values ('본인@gmail.com')
--   on conflict (id) do update set owner_email = excluded.owner_email;
