-- 0017: 지출 대분류마다 고정 색 (도넛 차트·거래 목록 배지에 같은 색)
-- color_index: 0~10은 각자 색, 11은 회색(색을 다 쓴 뒤 새로 만든 대분류). 화면의 색 목록은 src/lib/categoryColors.ts
-- 한 번 정해진 색은 이름이나 순서를 바꿔도 그대로다.

alter table public.categories
  add column if not exists color_index smallint check (color_index between 0 and 11);

-- 기존 지출 대분류: 지금 순서대로 0, 1, 2 … (11개가 넘으면 회색)
update public.categories c
set color_index = least(r.rn - 1, 11)
from (
  select id, row_number() over (partition by household_id order by sort_order, created_at) as rn
  from public.categories
  where parent_id is null and kind = 'expense'
) r
where c.id = r.id and c.color_index is null;

-- 생활비(기타)는 아내 연결 전까지만 쓰는 임시 분류라 회색
update public.categories set color_index = 11
where parent_id is null and kind = 'expense' and is_temporary;

-- 새 지출 대분류: 아직 안 쓴 색 중 가장 앞 번호, 다 썼으면 회색
create or replace function public.categories_assign_color()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is null and new.kind = 'expense' and new.color_index is null then
    if new.is_temporary then
      new.color_index := 11;
    else
      select coalesce(min(i), 11) into new.color_index
      from generate_series(0, 10) as i
      where i not in (
        select c.color_index from public.categories c
        where c.household_id = new.household_id and c.parent_id is null and c.kind = 'expense'
          and c.color_index is not null
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists categories_assign_color on public.categories;
create trigger categories_assign_color
  before insert on public.categories
  for each row execute function public.categories_assign_color();
