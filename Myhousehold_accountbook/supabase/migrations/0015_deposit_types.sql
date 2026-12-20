-- 우리집가계부 0015: 입금 종류 — 급여 / 환불 / 정산 / 이자 / 기타 (2026-12-20 결정, PRD 8.4)
-- - 급여: 지금처럼 수입(급여). 예산 계산에 들어간다.
-- - 환불·정산: 원래 지출에 연결하고, 그 지출을 원래 날짜에서 줄인다 (마이너스 거래를 만들지 않음).
--   입금 자체는 지출 제외(사유 refund/settlement)로 남는다. 연결할 지출이 없으면 '기타'로 처리한다.
-- - 이자: 무시 (지출 제외, 사유 interest). 기록만 남는다.
-- - 기타: 무시(수입 아님) 또는 수입으로 기록(분류 '수입 › 기타'). 기타 수입은 예산 계산에 넣지 않는다.
-- 여러 번 실행해도 안전하다.

-- ── 제외 사유에 환불·정산·이자 추가 ───────────────────────
alter table public.transactions drop constraint if exists transactions_exclude_reason_check;
alter table public.transactions add constraint transactions_exclude_reason_check
  check (exclude_reason in ('card_bill', 'own_transfer', 'cash_withdrawal', 'voucher_purchase', 'not_income', 'other',
                            'refund', 'settlement', 'interest'));

-- ── 연결: 환불·정산 입금 → 지출 ─────────────────────────
alter table public.transactions add column if not exists linked_tx_id uuid references public.transactions (id) on delete set null;
-- 지출에서 줄어든 금액 (연결된 환불·정산의 합). 트리거만 고친다.
alter table public.transactions add column if not exists refunded_amount bigint not null default 0;
create index if not exists transactions_linked_idx on public.transactions (linked_tx_id) where linked_tx_id is not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_linked_check') then
    alter table public.transactions add constraint transactions_linked_check
      check (linked_tx_id is null or (kind = 'excluded' and exclude_reason in ('refund', 'settlement')));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_refunded_check') then
    alter table public.transactions add constraint transactions_refunded_check
      check (refunded_amount >= 0 and refunded_amount <= amount and (kind = 'expense' or refunded_amount = 0));
  end if;
end $$;

-- 연결이 생기거나 바뀌거나 지워지면 지출의 refunded_amount 를 다시 계산한다.
create or replace function public.transactions_sync_refunded()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[] := '{}';
  x uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.linked_tx_id is not null then ids := ids || old.linked_tx_id; end if;
  if tg_op in ('INSERT', 'UPDATE') and new.linked_tx_id is not null then ids := ids || new.linked_tx_id; end if;
  foreach x in array ids loop
    update public.transactions e
       set refunded_amount = coalesce((
             select sum(d.amount) from public.transactions d
              where d.linked_tx_id = e.id and d.kind = 'excluded'), 0)
     where e.id = x;
  end loop;
  return null;
end;
$$;
revoke all on function public.transactions_sync_refunded() from public, anon, authenticated;

drop trigger if exists transactions_sync_refunded on public.transactions;
create trigger transactions_sync_refunded
  after insert or delete or update of linked_tx_id, amount, kind on public.transactions
  for each row
  when (pg_trigger_depth() < 1)
  execute function public.transactions_sync_refunded();

-- ── 수입 › 기타 분류 (기타 수입 기록용, 예산 제외) ─────────
insert into public.categories (household_id, parent_id, kind, name, sort_order)
select p.household_id, p.id, 'income', '기타', 2
from public.categories p
where p.kind = 'income' and p.parent_id is null and p.name = '수입'
on conflict on constraint categories_unique_name do nothing;

-- ── 입금 정리 ────────────────────────────────────────────
create or replace function public.review_deposit(
  p_id uuid,
  p_action text,          -- salary | refund | settlement | interest | other_ignore | other_income
  p_link uuid default null,
  p_prev_month boolean default false,
  p_detail text default null,
  p_memo text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx public.transactions;
  e public.transactions;
  cat uuid;
  det text := nullif(btrim(coalesce(p_detail, '')), '');
  mem text := nullif(btrim(coalesce(p_memo, '')), '');
begin
  select * into tx from public.transactions
   where id = p_id and household_id in (select public.my_household_ids())
   for update;
  if not found or tx.kind <> 'income' or tx.status <> 'income_pending' then
    raise exception 'not pending' using errcode = '22023';
  end if;

  if p_action in ('salary', 'other_income') then
    select s.id into cat from public.categories s join public.categories p on p.id = s.parent_id
     where s.household_id = tx.household_id and s.kind = 'income' and not s.is_hidden
       and s.name = case p_action when 'salary' then '급여' else '기타' end
     limit 1;
    if cat is null then raise exception 'no category' using errcode = '23514'; end if;
    update public.transactions
       set category_id = cat, status = 'done', detail = det, memo = mem,
           count_as_prev_month = (p_action = 'salary' and coalesce(p_prev_month, false))
     where id = tx.id;

  elsif p_action in ('refund', 'settlement') then
    select * into e from public.transactions
     where id = p_link and household_id = tx.household_id
     for update;
    if not found or e.kind <> 'expense' or e.status not in ('done', 'unclassified') or e.tx_date > tx.tx_date then
      raise exception 'bad link' using errcode = '22023';
    end if;
    if e.amount - e.refunded_amount < tx.amount then
      raise exception 'too large' using errcode = '22003';
    end if;
    update public.transactions
       set kind = 'excluded', exclude_reason = p_action, linked_tx_id = e.id, category_id = null,
           count_as_prev_month = false, status = 'done', detail = det, memo = mem
     where id = tx.id;

  elsif p_action in ('interest', 'other_ignore') then
    update public.transactions
       set kind = 'excluded', exclude_reason = case p_action when 'interest' then 'interest' else 'not_income' end,
           category_id = null, count_as_prev_month = false, status = 'done', detail = det, memo = mem
     where id = tx.id;

  else
    raise exception 'bad action' using errcode = '22023';
  end if;
  return 'ok';
end;
$$;
revoke all on function public.review_deposit(uuid, text, uuid, boolean, text, text) from public, anon;
grant execute on function public.review_deposit(uuid, text, uuid, boolean, text, text) to authenticated;
