-- 0019: 아내 합류 1단계 — 이메일 등록으로 초대 (PRD 12장 4단계)
-- 관리자가 설정에서 구글 이메일을 등록해 두면, 그 계정으로 구글 로그인할 때 같은 우리집 구성원이 된다.
-- 새 구성원은 수입 집계 대상이 아니다 (기준 수입은 본인 급여만, CLAUDE.md 15).

create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  created_at timestamptz not null default now(),
  constraint household_invites_email_unique unique (email)
);
alter table public.household_invites enable row level security;

drop policy if exists household_invites_select on public.household_invites;
create policy household_invites_select on public.household_invites
  for select to authenticated using (household_id in (select public.my_household_ids()));
grant select on public.household_invites to authenticated;
-- 넣기·지우기는 아래 함수로만 (관리자 확인)

-- ── 내가 우리집 관리자인가 (관리자 이메일로 로그인한 구성원) ──
create or replace function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m, public.app_owner o
    where m.user_id = auth.uid() and lower(m.email) = lower(o.owner_email)
  )
$$;
revoke all on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;

-- ── 초대 등록 ──
create or replace function public.invite_member(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_household uuid;
  v_id uuid;
begin
  if not public.am_i_admin() then
    raise exception '관리자만 초대할 수 있어요' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception '이메일 형식' using errcode = '22023';
  end if;
  if exists (select 1 from public.members where lower(email) = v_email) then
    raise exception '이미 구성원' using errcode = '23505';
  end if;

  select household_id into v_household from public.members where user_id = auth.uid();
  insert into public.household_invites (household_id, email) values (v_household, v_email)
  on conflict (email) do nothing
  returning id into v_id;
  if v_id is null then
    raise exception '이미 초대됨' using errcode = '23505';
  end if;
  return v_id;
end;
$$;
revoke all on function public.invite_member(text) from public, anon;
grant execute on function public.invite_member(text) to authenticated;

-- ── 초대 취소 ──
create or replace function public.cancel_invite(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.am_i_admin() then
    raise exception '관리자만 취소할 수 있어요' using errcode = '42501';
  end if;
  delete from public.household_invites
  where id = p_id and household_id in (select public.my_household_ids());
end;
$$;
revoke all on function public.cancel_invite(uuid) from public, anon;
grant execute on function public.cancel_invite(uuid) to authenticated;

-- ── 로그인 직후: 이미 구성원 → 그 우리집 / 초대된 이메일 → 합류 / 관리자 첫 로그인 → 우리집 생성 ──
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
  v_name text := coalesce(v_claims -> 'user_metadata' ->> 'full_name', v_claims -> 'user_metadata' ->> 'name');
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

  if coalesce(v_claims -> 'app_metadata' ->> 'provider', '') <> 'google' or v_email = '' then
    return null;
  end if;

  -- 초대된 이메일이면 그 우리집에 합류 (초대는 한 번 쓰면 지운다)
  delete from public.household_invites where email = v_email
  returning household_id into v_household_id;
  if v_household_id is not null then
    insert into public.members (household_id, user_id, email, display_name, is_income_counted)
    values (v_household_id, v_uid, v_email, v_name, false);
    return v_household_id;
  end if;

  if not exists (select 1 from public.app_owner where lower(owner_email) = v_email) then
    return null;
  end if;

  insert into public.households default values
  returning id into v_household_id;

  -- 동시에 두 번 불려도 user_id unique 때문에 두 번째는 실패하고 통째로 되돌려진다.
  insert into public.members (household_id, user_id, email, display_name)
  values (v_household_id, v_uid, v_email, v_name);

  return v_household_id;
end;
$$;
revoke all on function public.claim_household() from public, anon;
grant execute on function public.claim_household() to authenticated;
