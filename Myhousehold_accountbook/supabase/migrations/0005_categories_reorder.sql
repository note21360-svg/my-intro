-- 우리집가계부 0005: 분류 드래그 순서 + 분류별 사용 건수
-- 여러 번 실행해도 안전하다. 0004 다음에 실행한다.

-- ▲▼ 한 칸 이동은 드래그로 바뀌어 더 쓰지 않는다.
drop function if exists public.move_category(uuid, boolean);

-- ── 순서 한꺼번에 정하기 ──
-- p_ids: 같은 단계(같은 대분류 아래, 또는 대분류끼리)의 분류를 새 순서대로.
-- 목록에 없는 형제(숨긴 분류 등)는 기존 순서대로 뒤에 붙인다.
-- 다른 대분류로 옮기는 일은 하지 않는다(parent_id는 바꾸지 않음).
create or replace function public.reorder_categories(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_first record;
  v_count integer;
begin
  if p_ids is null or array_length(p_ids, 1) is null then
    return;
  end if;

  select household_id, parent_id, kind into v_first from public.categories where id = p_ids[1];
  if not found or v_first.kind <> 'expense' then
    raise exception '잘못된 분류' using errcode = '23514';
  end if;

  -- 모두 같은 우리집·같은 단계여야 한다.
  select count(*) into v_count
  from public.categories
  where id = any (p_ids)
    and household_id = v_first.household_id
    and kind = v_first.kind
    and parent_id is not distinct from v_first.parent_id;
  if v_count <> cardinality(p_ids) then
    raise exception '같은 단계가 아님' using errcode = '23514';
  end if;

  with ordered as (
    select c.id,
           row_number() over (
             order by array_position(p_ids, c.id) nulls last, c.sort_order, c.name
           ) as rn
    from public.categories c
    where c.household_id = v_first.household_id
      and c.kind = v_first.kind
      and c.parent_id is not distinct from v_first.parent_id
  )
  update public.categories c
  set sort_order = o.rn
  from ordered o
  where c.id = o.id and c.sort_order is distinct from o.rn;
end;
$$;
revoke all on function public.reorder_categories(uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid[]) to authenticated;

-- ── 분류별 거래 건수 (이름 변경 확인 문구용) ──
create or replace function public.category_usage()
returns table (category_id uuid, tx_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.category_id, count(*)
  from public.transactions t
  where t.category_id is not null
  group by t.category_id;
$$;
revoke all on function public.category_usage() from public, anon;
grant execute on function public.category_usage() to authenticated;
