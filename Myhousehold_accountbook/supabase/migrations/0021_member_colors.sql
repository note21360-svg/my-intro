-- 0021: 구성원마다 고정 색 (거래 목록 '누가 썼는지' 동그라미). 우리집에 들어온 순서대로 0, 1, 2, …
alter table public.members add column if not exists color_index smallint check (color_index between 0 and 3);

update public.members m set color_index = x.n
from (select id, (row_number() over (partition by household_id order by created_at) - 1) % 4 as n from public.members) x
where m.id = x.id and m.color_index is null;

create or replace function public.members_assign_color()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.color_index is null then
    select coalesce(min(n), 0) into new.color_index
    from generate_series(0, 3) n
    where n not in (select color_index from public.members where household_id = new.household_id and color_index is not null);
  end if;
  return new;
end;
$$;
drop trigger if exists members_assign_color on public.members;
create trigger members_assign_color before insert on public.members
  for each row execute function public.members_assign_color();
