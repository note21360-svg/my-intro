-- 우리집가계부 0002: 분류 (PRD 7장, 9장)
-- 대분류·소분류 2단계. 대분류는 parent_id가 비어 있고, 소분류는 대분류를 가리킨다.
-- 여러 번 실행해도 안전하다.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  parent_id uuid references public.categories (id) on delete restrict,
  kind text not null check (kind in ('expense', 'income')),
  name text not null check (char_length(name) between 1 and 20),
  color text,                                   -- PRD 9장 '색'. 값은 아직 정하지 않았다.
  sort_order integer not null default 0,
  is_hidden boolean not null default false,     -- 삭제 대신 숨김 (과거 기록 유지)
  is_temporary boolean not null default false,  -- 생활비(임시). 4단계(아내 합류)에서 숨긴다.
  created_at timestamptz not null default now(),
  constraint categories_unique_name unique nulls not distinct (household_id, parent_id, name)
);
create index if not exists categories_household_idx on public.categories (household_id, kind, sort_order);

-- ── 행 단위 보안: 같은 우리집 구성원만 본다 ──
alter table public.categories enable row level security;

drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select to authenticated
  using (household_id in (select public.my_household_ids()));

-- 추가·이름 변경·순서·숨김은 분류 편집 단위에서 연다. 지금은 읽기만.
revoke all on public.categories from anon, authenticated;
grant select on public.categories to authenticated;

-- ── 기본 분류 넣기 (구글 시트와 동일 + 임시 생활비(기타) + 수입) ──
-- 그 우리집에 분류가 하나도 없을 때만 넣는다.
create or replace function public.seed_default_categories(p_household_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_id uuid;
  r record;
begin
  if exists (select 1 from public.categories where household_id = p_household_id) then
    return;
  end if;

  for r in
    select * from (values
      (1,  'expense', '고정비',   array['관리비','대출이자','통신비','보험료','세금'], false),
      (2,  'expense', '교통비',   array['대중교통비','주유비','택시비','하이패스비','주차비'], false),
      (3,  'expense', '생필품비', array['주방/욕실','소모품','아기용품','가구','기타생필품'], false),
      (4,  'expense', '식비',     array['식재료비','외식','간식/카페','배달','술'], false),
      (5,  'expense', '자기개발', array['강의','자격증','도서','구독','운동'], false),
      (6,  'expense', '여가',     array['OTT','문화생활','여행'], false),
      (7,  'expense', '꾸밈비',   array['의류','미용','잡화','아기옷'], false),
      (8,  'expense', '의료',     array['병원','약국','영양제'], false),
      (9,  'expense', '관계비',   array['데이트','모임','선물','가족'], false),
      (10, 'expense', '경조사비', array['축의금','부의금'], false),
      (11, 'expense', '이벤트비', array['잡비','출산','차량'], false),
      (12, 'expense', '생활비',   array['기타'], true),
      (1,  'income',  '수입',     array['급여','부수입','기타수입'], false)
    ) as t(ord, kind, name, children, temp)
  loop
    insert into public.categories (household_id, kind, name, sort_order, is_temporary)
    values (p_household_id, r.kind, r.name, r.ord, r.temp)
    returning id into v_parent_id;

    insert into public.categories (household_id, parent_id, kind, name, sort_order, is_temporary)
    select p_household_id, v_parent_id, r.kind, c.name, c.ord, r.temp
    from unnest(r.children) with ordinality as c(name, ord);
  end loop;
end;
$$;
revoke all on function public.seed_default_categories(uuid) from public, anon, authenticated;

-- 새 우리집이 만들어지면 기본 분류를 자동으로 넣는다.
create or replace function public.households_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_default_categories(new.id);
  return new;
end;
$$;
revoke all on function public.households_after_insert() from public, anon, authenticated;

drop trigger if exists households_seed_categories on public.households;
create trigger households_seed_categories
  after insert on public.households
  for each row execute function public.households_after_insert();

-- 이미 있는 우리집에도 넣는다 (분류가 없을 때만).
select public.seed_default_categories(id) from public.households;
