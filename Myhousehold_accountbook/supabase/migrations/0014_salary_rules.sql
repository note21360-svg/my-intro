-- 우리집가계부 0014: 급여 보낸 사람 규칙과 1~5일 입금 예외 (2026-12-20)
-- - 보낸 사람에 '약국' 또는 '급여'가 들어 있으면 수입(급여)으로 확정한다.
-- - 다만 매달 1~5일 입금은 전달 급여일 수 있으므로 확정하지 않고 '수입 확인 대기'로 남긴다.
--   (급여는 말일·마지막 근무일 또는 다음 달 5일 이전에 들어온다.)
-- - 그 외 입금은 지금처럼 '수입 확인 대기'.
-- 여러 번 실행해도 안전하다.

create or replace function public.apply_classify_rules(p_tx uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  tx public.transactions;
  rk text;
  rule public.classify_rules;
  salary uuid;
begin
  select * into tx from public.transactions where id = p_tx;
  if not found or tx.source <> 'auto' or tx.counterparty is null
     or tx.status not in ('unclassified', 'needs_review', 'income_pending') then
    return false;
  end if;

  -- 계좌 거래(입금, 규칙 없는 출금)에서 본인 이름 → 내 계좌 간 이체 (PRD 6.1, 6.3)
  if (tx.kind = 'income' or tx.status = 'needs_review') and exists (
    select 1 from public.members m
    where m.household_id = tx.household_id and nullif(btrim(coalesce(m.self_name, '')), '') is not null
      and position(lower(btrim(m.self_name)) in lower(tx.counterparty)) > 0
  ) then
    update public.transactions
      set kind = 'excluded', exclude_reason = case when tx.kind = 'income' then 'not_income' else 'own_transfer' end,
          category_id = null, count_as_prev_month = false, status = 'done'
      where id = tx.id;
    return true;
  end if;

  rk := case when tx.kind = 'income' then 'sender'
             when tx.status = 'needs_review' then 'receiver'
             else 'merchant' end;

  select r.* into rule from public.classify_rules r
  where r.household_id = tx.household_id and r.kind = rk
    and position(lower(r.pattern) in lower(tx.counterparty)) > 0
  order by char_length(r.pattern) desc, r.created_at desc
  limit 1;
  if not found then
    return false;
  end if;

  if rule.action = 'category' then
    -- 숨긴 분류면 적용하지 않는다 (새 거래에 숨긴 분류를 쓰지 않음)
    if not exists (
      select 1 from public.categories s join public.categories p on p.id = s.parent_id
      where s.id = rule.category_id and not s.is_hidden and not p.is_hidden
    ) then
      return false;
    end if;
    update public.transactions set category_id = rule.category_id, status = 'done' where id = tx.id;
  elsif rule.action = 'exclude' then
    update public.transactions
      set kind = 'excluded', exclude_reason = rule.exclude_reason, category_id = null, status = 'done'
      where id = tx.id;
  elsif rule.action = 'income' then
    -- 1~5일 입금은 전달 수입일 수 있다. 귀속월은 자동으로 정하지 않으므로 확정하지 않고
    -- '수입 확인 대기'로 남겨 정리 화면에서 '전달 수입으로 처리'를 고르게 한다 (PRD 8.4).
    if extract(day from tx.tx_date) between 1 and 5 then
      return false;
    end if;
    select s.id into salary from public.categories s
    where s.household_id = tx.household_id and s.kind = 'income' and s.name = '급여'
      and s.parent_id is not null and not s.is_hidden
    limit 1;
    if salary is null then
      return false;
    end if;
    update public.transactions set category_id = salary, status = 'done' where id = tx.id;
  elsif rule.action = 'not_income' then
    update public.transactions
      set kind = 'excluded', exclude_reason = 'not_income', category_id = null, count_as_prev_month = false, status = 'done'
      where id = tx.id;
  end if;
  return true;
end;
$$;

revoke all on function public.apply_classify_rules(uuid) from public, anon, authenticated;

insert into public.classify_rules (household_id, kind, pattern, action, created_by)
select h.id, 'sender', v.pattern, 'income',
       (select m.id from public.members m where m.household_id = h.id order by m.created_at limit 1)
from public.households h
cross join (values ('약국'), ('급여')) as v(pattern)
on conflict (household_id, kind, pattern) do nothing;
