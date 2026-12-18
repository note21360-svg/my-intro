-- 우리집가계부 0003: 분류 편집 + 수입은 급여만
-- 여러 번 실행해도 안전하다. 0002 다음에 실행한다.

-- ── 수입은 급여만 (PRD 7장) ────────────────────────
-- 예전 기본값으로 들어간 부수입·기타수입을 지운다. (아직 거래가 없을 때 만든 것)
delete from public.categories c
using public.categories p
where c.parent_id = p.id
  and p.kind = 'income' and p.name = '수입'
  and c.name in ('부수입', '기타수입');

-- ── 소분류는 같은 우리집·같은 종류의 '대분류' 아래에만 둘 수 있다 (2단계) ──
create or replace function public.categories_check_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p record;
begin
  if new.parent_id is null then
    return new;
  end if;
  select household_id, parent_id, kind into p from public.categories where id = new.parent_id;
  if not found or p.household_id <> new.household_id or p.parent_id is not null or p.kind <> new.kind then
    raise exception '잘못된 대분류' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists categories_check_parent on public.categories;
create trigger categories_check_parent
  before insert or update of parent_id, kind, household_id on public.categories
  for each row execute function public.categories_check_parent();

-- ── 편집 권한: 지출 분류만. 수입(급여)은 고정 ──
drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories
  for insert to authenticated
  with check (household_id in (select public.my_household_ids()) and kind = 'expense');

drop policy if exists categories_update on public.categories;
create policy categories_update on public.categories
  for update to authenticated
  using (household_id in (select public.my_household_ids()) and kind = 'expense')
  with check (household_id in (select public.my_household_ids()) and kind = 'expense');

-- 삭제는 하지 않는다(숨김으로 대신한다). 고칠 수 있는 칸은 이름·순서·숨김뿐.
revoke all on public.categories from anon, authenticated;
grant select on public.categories to authenticated;
grant insert (household_id, parent_id, kind, name, sort_order) on public.categories to authenticated;
grant update (name, sort_order, is_hidden) on public.categories to authenticated;

-- ── 분류 추가: 같은 단계의 맨 뒤에 붙인다 ──
-- 부르는 사람 권한으로 실행된다(행 단위 보안 그대로 적용).
create or replace function public.add_category(p_parent_id uuid, p_name text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_household_id uuid;
  v_kind text := 'expense';
  v_order integer;
  v_id uuid;
begin
  select household_id into v_household_id from public.members where user_id = auth.uid();
  if v_household_id is null then
    raise exception '우리집 없음' using errcode = '42501';
  end if;

  if p_parent_id is not null then
    select kind into v_kind from public.categories where id = p_parent_id;
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_order
  from public.categories
  where household_id = v_household_id and kind = v_kind and parent_id is not distinct from p_parent_id;

  insert into public.categories (household_id, parent_id, kind, name, sort_order)
  values (v_household_id, p_parent_id, v_kind, p_name, v_order)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.add_category(uuid, text) from public, anon;
grant execute on function public.add_category(uuid, text) to authenticated;

-- ── 순서 바꾸기: 바로 위(또는 아래) 칸과 자리를 바꾼다 ──
create or replace function public.move_category(p_id uuid, p_up boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me record;
  other record;
begin
  select id, household_id, parent_id, kind, sort_order into me from public.categories where id = p_id;
  if not found then
    return;
  end if;

  if p_up then
    select id, sort_order into other from public.categories
    where household_id = me.household_id and kind = me.kind
      and parent_id is not distinct from me.parent_id and sort_order < me.sort_order
    order by sort_order desc limit 1;
  else
    select id, sort_order into other from public.categories
    where household_id = me.household_id and kind = me.kind
      and parent_id is not distinct from me.parent_id and sort_order > me.sort_order
    order by sort_order asc limit 1;
  end if;
  if not found then
    return; -- 이미 맨 위(맨 아래)
  end if;

  update public.categories set sort_order = other.sort_order where id = me.id;
  update public.categories set sort_order = me.sort_order where id = other.id;
end;
$$;
revoke all on function public.move_category(uuid, boolean) from public, anon;
grant execute on function public.move_category(uuid, boolean) to authenticated;
