-- 우리집가계부 0012: 자동 분류 규칙 (PRD 6장, 5.5)
-- 규칙 종류: 가맹점(카드) / 받는 곳(카카오뱅크 출금) / 보낸 사람(카카오뱅크 입금). '이 글자를 포함하면' 처리.
-- 여러 규칙이 맞으면 글자가 긴(더 구체적인) 규칙, 같으면 나중에 만든 규칙을 쓴다.
-- 본인 이름(설정값, members.self_name)은 규칙 표가 아니라 설정에서 읽는다: 출금 → 지출 제외(내 계좌 간 이체), 입금 → 수입 아님.
-- 여러 번 실행해도 안전하다. 0011 다음에 실행한다.

create table if not exists public.classify_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('merchant', 'receiver', 'sender')),       -- 가맹점 / 받는 곳 / 보낸 사람
  pattern text not null check (char_length(btrim(pattern)) between 1 and 50),  -- 포함할 글자
  action text not null check (action in ('category', 'exclude', 'income', 'not_income')),
  category_id uuid references public.categories (id),
  exclude_reason text check (exclude_reason in ('card_bill', 'own_transfer', 'cash_withdrawal', 'voucher_purchase', 'other')),
  created_by uuid references public.members (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, kind, pattern),
  -- 보낸 사람은 수입/수입 아님만, 가맹점·받는 곳은 분류/지출 제외만
  constraint classify_rules_kind_action check (
    (kind = 'sender' and action in ('income', 'not_income'))
    or (kind <> 'sender' and action in ('category', 'exclude'))
  ),
  constraint classify_rules_category check ((action = 'category') = (category_id is not null)),
  constraint classify_rules_reason check ((action = 'exclude') = (exclude_reason is not null))
);

-- 분류는 같은 우리집의 지출 '소분류'여야 한다
create or replace function public.classify_rules_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.pattern := btrim(new.pattern);
  new.updated_at := now();
  if new.category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.household_id = new.household_id and c.kind = 'expense' and c.parent_id is not null
  ) then
    raise exception '잘못된 분류' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists classify_rules_check on public.classify_rules;
create trigger classify_rules_check
  before insert or update on public.classify_rules
  for each row execute function public.classify_rules_check();

alter table public.classify_rules enable row level security;

drop policy if exists classify_rules_select on public.classify_rules;
create policy classify_rules_select on public.classify_rules
  for select to authenticated using (household_id in (select public.my_household_ids()));

drop policy if exists classify_rules_insert on public.classify_rules;
create policy classify_rules_insert on public.classify_rules
  for insert to authenticated
  with check (
    household_id in (select public.my_household_ids())
    and created_by in (select m.id from public.members m where m.user_id = (select auth.uid()))
  );

drop policy if exists classify_rules_update on public.classify_rules;
create policy classify_rules_update on public.classify_rules
  for update to authenticated
  using (household_id in (select public.my_household_ids()))
  with check (household_id in (select public.my_household_ids()));

drop policy if exists classify_rules_delete on public.classify_rules;
create policy classify_rules_delete on public.classify_rules
  for delete to authenticated using (household_id in (select public.my_household_ids()));

revoke all on public.classify_rules from anon, authenticated;
grant select, delete on public.classify_rules to authenticated;
grant insert (household_id, kind, pattern, action, category_id, exclude_reason, created_by) on public.classify_rules to authenticated;
grant update (pattern, action, category_id, exclude_reason) on public.classify_rules to authenticated;

-- ── 규칙 적용 (내부용): 자동 수집 거래 하나에 규칙을 찾아 채운다. 적용했으면 true ──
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

-- ── 알림 처리: 0010과 같고, 거래를 만든 뒤 규칙을 적용하는 줄만 더했다 ──
create or replace function public.process_notification(p_raw_id uuid, p_parsed jsonb)
returns text
language plpgsql
set search_path = ''
as $$
declare
  r public.raw_notifications;
  k text := p_parsed ->> 'kind';
  pm text := nullif(btrim(coalesce(p_parsed ->> 'paymentMethod', '')), '');
  amt bigint;
  d date;
  t time;
  merchant text;
  existing uuid;
  tx uuid;
  partner public.raw_notifications;
begin
  select * into r from public.raw_notifications where id = p_raw_id for update;
  if not found or r.result <> 'pending' then
    return null;
  end if;

  -- 같은 우리집 안의 알림은 한 줄로 처리한다 (동시에 두 기기에서 와도 중복 판정이 어긋나지 않게)
  perform pg_advisory_xact_lock(hashtext('ingest:' || r.household_id::text));

  update public.raw_notifications set parsed = p_parsed where id = r.id;

  -- 1) 같은 원문 → 중복 (보낸 기기·사람과 상관없이 우리집 단위)
  select x.transaction_id into existing
  from public.raw_notifications x
  where x.household_id = r.household_id and x.content_hash = r.content_hash and x.id <> r.id
  order by x.received_at
  limit 1;
  if found then
    update public.raw_notifications set result = 'duplicate', transaction_id = existing, note = '같은 원문' where id = r.id;
    return 'duplicate';
  end if;

  -- 2) 무시 / 실패
  if k = 'ignored' then
    update public.raw_notifications set result = 'ignored', note = left(p_parsed ->> 'reason', 200) where id = r.id;
    return 'ignored';
  end if;
  if k is null or k not in ('card', 'onnuri', 'bank') then
    update public.raw_notifications set result = 'failed', note = left(coalesce(p_parsed ->> 'reason', '해석 실패'), 200) where id = r.id;
    return 'failed';
  end if;
  if pm is null or char_length(pm) > 20 then
    update public.raw_notifications set result = 'failed', note = '결제수단을 모름' where id = r.id;
    return 'failed';
  end if;

  amt := (p_parsed ->> 'amount')::bigint;
  if amt is null or amt <= 0 or amt > 10000000000 then
    update public.raw_notifications set result = 'failed', note = '금액이 이상함' where id = r.id;
    return 'failed';
  end if;

  -- 3) 온누리상품권 사용: 2분 안의 같은 카드사·같은 금액 승인에 결제수단만 바꿔 붙인다 (새 거래 없음)
  if k = 'onnuri' then
    select tr.id into tx
    from public.transactions tr
    where tr.household_id = r.household_id and tr.source = 'auto' and tr.kind = 'expense'
      and tr.card_or_account = pm and tr.payment_method = pm and tr.amount = amt
      and tr.status <> 'cancelled'
      and abs(extract(epoch from (tr.created_at - r.received_at))) <= 120
    order by abs(extract(epoch from (tr.created_at - r.received_at)))
    limit 1;
    if found then
      update public.transactions set payment_method = '온누리상품권' where id = tx;
      update public.raw_notifications set result = 'success', transaction_id = tx, note = '승인 거래에 붙임' where id = r.id;
      return 'success';
    end if;
    -- 승인이 나중에 오면 그때 붙인다 (아래 카드 승인 처리)
    update public.raw_notifications set result = 'failed', note = '짝이 되는 승인을 아직 못 찾음' where id = r.id;
    return 'failed';
  end if;

  d := (p_parsed ->> 'date')::date;
  t := nullif(p_parsed ->> 'time', '')::time;
  if d is null then
    update public.raw_notifications set result = 'failed', note = '날짜가 없음' where id = r.id;
    return 'failed';
  end if;

  -- 4) 카카오뱅크 등 계좌
  if k = 'bank' then
    merchant := left(nullif(btrim(coalesce(p_parsed ->> 'counterparty', '')), ''), 100);
    if p_parsed ->> 'direction' = 'in' then
      -- 입금은 자동으로 수입 확정하지 않는다 → 수입 확인 대기
      insert into public.transactions (household_id, member_id, kind, amount, tx_date, tx_time, payment_method,
                                       card_or_account, counterparty, status, source)
      values (r.household_id, r.member_id, 'income', amt, d, t, pm,
              left(concat(p_parsed ->> 'accountAlias', '(', p_parsed ->> 'accountLast4', ')'), 60), merchant,
              'income_pending', 'auto')
      returning id into tx;
      perform public.apply_classify_rules(tx);
    elsif p_parsed ->> 'direction' = 'out' then
      if merchant like '%온누리%' then
        -- 상품권 구매는 지출에서 제외 (PRD 5.6)
        insert into public.transactions (household_id, member_id, kind, exclude_reason, amount, tx_date, tx_time,
                                         payment_method, card_or_account, counterparty, status, source)
        values (r.household_id, r.member_id, 'excluded', 'voucher_purchase', amt, d, t, pm,
                left(concat(p_parsed ->> 'accountAlias', '(', p_parsed ->> 'accountLast4', ')'), 60), merchant,
                'done', 'auto')
        returning id into tx;
      else
        -- 받는 곳 규칙은 3단계. 그때까지는 확인 필요 (지출 합계에 넣지 않음)
        insert into public.transactions (household_id, member_id, kind, amount, tx_date, tx_time, payment_method,
                                         card_or_account, counterparty, status, source)
        values (r.household_id, r.member_id, 'expense', amt, d, t, pm,
                left(concat(p_parsed ->> 'accountAlias', '(', p_parsed ->> 'accountLast4', ')'), 60), merchant,
                'needs_review', 'auto')
        returning id into tx;
        perform public.apply_classify_rules(tx);
      end if;
    else
      update public.raw_notifications set result = 'failed', note = '입금/출금을 모름' where id = r.id;
      return 'failed';
    end if;
    update public.raw_notifications set result = 'success', transaction_id = tx where id = r.id;
    return 'success';
  end if;

  -- 5) 카드
  merchant := left(nullif(btrim(coalesce(p_parsed ->> 'merchant', '')), ''), 100);
  if merchant is null then
    update public.raw_notifications set result = 'failed', note = '가맹점이 없음' where id = r.id;
    return 'failed';
  end if;

  if p_parsed ->> 'action' = 'cancel' then
    -- 원거래: 같은 카드사·날짜·가맹점·금액, 아직 취소 안 된 것. 시각이 있으면 가까운 것부터.
    select tr.id into tx
    from public.transactions tr
    where tr.household_id = r.household_id and tr.source = 'auto'
      and tr.card_or_account = pm and tr.amount = amt and tr.counterparty = merchant and tr.tx_date = d
      and tr.kind in ('expense', 'excluded') and tr.status <> 'cancelled'
    order by case when t is null or tr.tx_time is null then 0
                  else abs(extract(epoch from (tr.tx_time - t))) end,
             tr.created_at desc
    limit 1;
    if found then
      update public.transactions set status = 'cancelled' where id = tx;
      update public.raw_notifications set result = 'success', transaction_id = tx, note = '원거래를 취소됨으로 바꿈' where id = r.id;
      return 'success';
    end if;
    -- 마이너스 거래를 만들지 않는다 → 확인 필요
    update public.raw_notifications set result = 'failed', note = '원거래를 찾지 못한 취소' where id = r.id;
    return 'failed';
  end if;

  if p_parsed ->> 'action' <> 'approve' then
    update public.raw_notifications set result = 'failed', note = '승인/취소를 모름' where id = r.id;
    return 'failed';
  end if;

  -- 승인 중복: 같은 카드사·금액·가맹점, 승인시각 차이 2분 이내 (취소된 거래는 빼서 재결제는 살린다)
  if t is not null then
    select tr.id into existing
    from public.transactions tr
    where tr.household_id = r.household_id and tr.source = 'auto'
      and tr.card_or_account = pm and tr.amount = amt and tr.counterparty = merchant
      and tr.status <> 'cancelled' and tr.tx_time is not null
      and abs(extract(epoch from ((tr.tx_date + tr.tx_time) - (d + t)))) <= 120
    limit 1;
    if found then
      update public.raw_notifications set result = 'duplicate', transaction_id = existing, note = '2분 안의 같은 승인' where id = r.id;
      return 'duplicate';
    end if;
  end if;

  if merchant like '%온누리%' then
    -- 상품권 구매는 지출에서 제외 (PRD 5.6)
    insert into public.transactions (household_id, member_id, kind, exclude_reason, amount, tx_date, tx_time,
                                     payment_method, card_or_account, counterparty, installment_months, status, source)
    values (r.household_id, r.member_id, 'excluded', 'voucher_purchase', amt, d, t, pm, pm, merchant,
            (p_parsed ->> 'installmentMonths')::integer, 'done', 'auto')
    returning id into tx;
  else
    insert into public.transactions (household_id, member_id, kind, amount, tx_date, tx_time, payment_method,
                                     card_or_account, counterparty, installment_months, status, source)
    values (r.household_id, r.member_id, 'expense', amt, d, t, pm, pm, merchant,
            (p_parsed ->> 'installmentMonths')::integer, 'unclassified', 'auto')
    returning id into tx;
    perform public.apply_classify_rules(tx);

    -- 먼저 와서 기다리던 온누리상품권 사용 알림이 있으면 붙인다
    select x.* into partner
    from public.raw_notifications x
    where x.household_id = r.household_id and x.result = 'failed' and x.transaction_id is null
      and x.parsed ->> 'kind' = 'onnuri' and x.parsed ->> 'paymentMethod' = pm
      and (x.parsed ->> 'amount')::bigint = amt
      and abs(extract(epoch from (x.received_at - r.received_at))) <= 120
    order by abs(extract(epoch from (x.received_at - r.received_at)))
    limit 1;
    if found then
      update public.transactions set payment_method = '온누리상품권' where id = tx;
      update public.raw_notifications set result = 'success', transaction_id = tx, note = '승인 거래에 붙임' where id = partner.id;
    end if;
  end if;

  update public.raw_notifications set result = 'success', transaction_id = tx where id = r.id;
  return 'success';
end;
$$;

revoke all on function public.process_notification(uuid, jsonb) from public, anon, authenticated;

-- ── 저녁 정리 본체 (0011의 함수를 내부용 이름으로 옮김: 이름이 같은 함수가 둘이면 API가 고르지 못한다) ──
create or replace function public.review_transaction_core(
  p_id uuid,
  p_action text,
  p_category uuid default null,
  p_detail text default null,
  p_memo text default null,
  p_reason text default null,
  p_prev_month boolean default false
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  tx public.transactions;
  det text := nullif(btrim(coalesce(p_detail, '')), '');
  mem text := nullif(btrim(coalesce(p_memo, '')), '');
begin
  select * into tx from public.transactions t
  where t.id = p_id and t.household_id in (select public.my_household_ids())
  for update;
  if not found then
    raise exception '거래 없음' using errcode = '42501';
  end if;

  if p_action = 'classify' then
    if tx.kind <> 'expense' or tx.status not in ('unclassified', 'needs_review') then
      raise exception '정리할 거래가 아님' using errcode = '22023';
    end if;
    if p_category is null then
      raise exception '분류 필요' using errcode = '23514';
    end if;
    update public.transactions
      set category_id = p_category, status = 'done', detail = det, memo = mem
      where id = tx.id;

  elsif p_action = 'exclude' then
    if tx.kind <> 'expense' or tx.status not in ('unclassified', 'needs_review') then
      raise exception '정리할 거래가 아님' using errcode = '22023';
    end if;
    if p_reason is null or p_reason not in ('card_bill', 'own_transfer', 'cash_withdrawal', 'voucher_purchase', 'other') then
      raise exception '제외 사유 필요' using errcode = '22023';
    end if;
    update public.transactions
      set kind = 'excluded', exclude_reason = p_reason, category_id = null, status = 'done', detail = det, memo = mem
      where id = tx.id;

  elsif p_action = 'income' then
    if tx.kind <> 'income' or tx.status <> 'income_pending' then
      raise exception '정리할 거래가 아님' using errcode = '22023';
    end if;
    if p_category is null then
      raise exception '분류 필요' using errcode = '23514';
    end if;
    update public.transactions
      set category_id = p_category, status = 'done', count_as_prev_month = coalesce(p_prev_month, false),
          detail = det, memo = mem
      where id = tx.id;

  elsif p_action = 'not_income' then
    if tx.kind <> 'income' or tx.status <> 'income_pending' then
      raise exception '정리할 거래가 아님' using errcode = '22023';
    end if;
    update public.transactions
      set kind = 'excluded', exclude_reason = 'not_income', category_id = null, count_as_prev_month = false,
          status = 'done', detail = det, memo = mem
      where id = tx.id;

  elsif p_action = 'ignore' then
    if tx.status <> 'needs_review' then
      raise exception '확인 필요 거래만 무시할 수 있음' using errcode = '22023';
    end if;
    update public.raw_notifications set result = 'ignored', note = '정리 화면에서 무시' where transaction_id = tx.id;
    delete from public.transactions where id = tx.id;

  else
    raise exception '모르는 동작' using errcode = '22023';
  end if;

  return 'ok';
end;
$$;

revoke all on function public.review_transaction_core(uuid, text, uuid, text, text, text, boolean) from public, anon, authenticated;
drop function if exists public.review_transaction(uuid, text, uuid, text, text, text, boolean);

-- ── 저녁 정리: '앞으로 이 이름은 항상 이렇게' (p_remember) → 규칙 저장 (같은 글자가 있으면 덮어씀) ──
create or replace function public.review_transaction(
  p_id uuid,
  p_action text,
  p_category uuid default null,
  p_detail text default null,
  p_memo text default null,
  p_reason text default null,
  p_prev_month boolean default false,
  p_remember boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx public.transactions;
  me uuid;
  rk text;
  pat text;
begin
  select * into tx from public.transactions t
  where t.id = p_id and t.household_id in (select public.my_household_ids());
  if not found then
    raise exception '거래 없음' using errcode = '42501';
  end if;

  perform public.review_transaction_core(p_id, p_action, p_category, p_detail, p_memo, p_reason, p_prev_month);

  pat := left(btrim(coalesce(tx.counterparty, '')), 50);
  if coalesce(p_remember, false) and p_action <> 'ignore' and tx.source = 'auto' and pat <> '' then
    select m.id into me from public.members m where m.user_id = auth.uid() and m.household_id = tx.household_id;
    rk := case when tx.kind = 'income' then 'sender'
               when tx.status = 'needs_review' then 'receiver'
               else 'merchant' end;
    insert into public.classify_rules (household_id, kind, pattern, action, category_id, exclude_reason, created_by)
    values (
      tx.household_id, rk, pat,
      case p_action when 'classify' then 'category' else p_action end,
      case when p_action = 'classify' then p_category end,
      case when p_action = 'exclude' then p_reason end,
      me
    )
    on conflict (household_id, kind, pattern) do update
      set action = excluded.action, category_id = excluded.category_id, exclude_reason = excluded.exclude_reason;
  end if;
  return 'ok';
end;
$$;

revoke all on function public.review_transaction(uuid, text, uuid, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.review_transaction(uuid, text, uuid, text, text, text, boolean, boolean) to authenticated;

-- ── 초기 받는 곳 규칙 (PRD 6.1, 자동이체 목록). 이미 있는 글자는 건드리지 않는다. ──
-- 본인 이름 규칙은 설정의 '본인 이름'으로 처리한다 (위 apply_classify_rules).
insert into public.classify_rules (household_id, kind, pattern, action, category_id, exclude_reason, created_by)
select h.id, 'receiver', v.pattern, v.action,
       (select s.id from public.categories s join public.categories p on p.id = s.parent_id
        where s.household_id = h.id and s.kind = 'expense' and p.name = v.parent and s.name = v.child limit 1),
       v.reason,
       (select m.id from public.members m where m.household_id = h.id order by m.created_at limit 1)
from public.households h
cross join (values
  ('에스케이텔레콤', 'category', '고정비', '통신비', null),
  ('DB손해보험', 'category', '고정비', '보험료', null),
  ('교보생명', 'category', '고정비', '보험료', null),
  ('국민건강보험공단', 'category', '고정비', '보험료', null),
  ('서울아리수본부', 'category', '고정비', '관리비', null),
  ('국민의힘', 'category', '관계비', '가족', null),
  ('삼성카드', 'exclude', null, null, 'card_bill'),
  ('현대카드', 'exclude', null, null, 'card_bill'),
  ('우리카드', 'exclude', null, null, 'card_bill')
) as v(pattern, action, parent, child, reason)
where v.action = 'exclude'
   or exists (select 1 from public.categories s join public.categories p on p.id = s.parent_id
              where s.household_id = h.id and s.kind = 'expense' and p.name = v.parent and s.name = v.child)
on conflict (household_id, kind, pattern) do nothing;
