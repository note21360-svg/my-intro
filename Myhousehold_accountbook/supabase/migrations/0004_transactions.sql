-- 우리집가계부 0004: 거래 (PRD 8.1, 9장) — 1단계는 수동 입력만
-- 여러 번 실행해도 안전하다. 0003 다음에 실행한다.

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id),          -- 소유 구성원
  kind text not null check (kind in ('expense', 'income', 'excluded')),
  exclude_reason text check (exclude_reason in ('card_bill', 'own_transfer', 'cash_withdrawal', 'voucher_purchase', 'other')),
  amount bigint not null check (amount > 0 and amount <= 10000000000), -- 원, 정수
  tx_date date not null,                                            -- 한국 날짜
  tx_time time,                                                     -- 알림에 시각이 있을 때만
  payment_method text check (char_length(payment_method) between 1 and 20),
  card_or_account text,
  counterparty text,                                                -- 가맹점 또는 상대방
  installment_months integer check (installment_months between 1 and 60),
  category_id uuid references public.categories (id),               -- 소분류
  detail text check (char_length(detail) <= 100),                   -- 세부사항(사용목적)
  memo text check (char_length(memo) <= 200),                       -- 비고
  status text not null default 'done'
    check (status in ('unclassified', 'done', 'income_pending', 'needs_review', 'cancelled')),
  source text not null check (source in ('auto', 'manual')),
  count_as_prev_month boolean not null default false,               -- 수입만: '전달 수입으로 처리'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transactions_excluded_reason check ((kind = 'excluded') = (exclude_reason is not null)),
  constraint transactions_prev_month_income_only check (kind = 'income' or not count_as_prev_month)
);
create index if not exists transactions_household_date_idx on public.transactions (household_id, tx_date);
create index if not exists transactions_member_created_idx on public.transactions (member_id, created_at desc);

-- ── 분류 검사: 같은 우리집의 '소분류'여야 하고, 숨긴 분류는 새 거래에 못 쓴다 ──
-- 수입은 급여만(PRD 7장): 수입 거래의 분류는 수입 쪽 소분류여야 한다.
create or replace function public.transactions_check_category()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c record;
begin
  if new.category_id is null then
    if new.status = 'done' and new.kind <> 'excluded' then
      raise exception '분류 필요' using errcode = '23514';
    end if;
    return new;
  end if;

  select s.household_id, s.parent_id, s.kind, s.is_hidden, p.is_hidden as parent_hidden
    into c
  from public.categories s
  join public.categories p on p.id = s.parent_id
  where s.id = new.category_id;

  if not found or c.household_id <> new.household_id or c.kind <> new.kind then
    raise exception '잘못된 분류' using errcode = '23514';
  end if;

  -- 새로 고르는 경우에만 숨김을 막는다. 과거 거래의 분류가 나중에 숨겨져도 그대로 둔다.
  if (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and (c.is_hidden or c.parent_hidden) then
    raise exception '숨긴 분류' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_check_category on public.transactions;
create trigger transactions_check_category
  before insert or update of category_id, kind, household_id on public.transactions
  for each row execute function public.transactions_check_category();

-- ── 행 단위 보안 ──
alter table public.transactions enable row level security;

drop policy if exists transactions_select on public.transactions;
create policy transactions_select on public.transactions
  for select to authenticated
  using (household_id in (select public.my_household_ids()));

-- 수동 입력: 내 이름(구성원)으로만, 내 우리집에만.
drop policy if exists transactions_insert_manual on public.transactions;
create policy transactions_insert_manual on public.transactions
  for insert to authenticated
  with check (
    household_id in (select public.my_household_ids())
    and member_id in (select m.id from public.members m where m.user_id = (select auth.uid()))
    and source = 'manual'
  );

-- 수정·삭제는 달력 단위에서 연다. 지금은 보기와 추가만.
revoke all on public.transactions from anon, authenticated;
grant select on public.transactions to authenticated;
grant insert (household_id, member_id, kind, amount, tx_date, payment_method, category_id,
              detail, memo, status, source, count_as_prev_month)
  on public.transactions to authenticated;
