-- 우리집가계부 0022: 사람별 카드, 직접 입력 ↔ 카드 알림 중복은 '확인 필요'로 (PRD 8.1, 8.2)
-- - member_cards: 구성원마다 쓰는 카드 이름. 직접 입력할 때 로그인한 사람의 카드만 결제수단으로 보인다.
-- - 같은 사람·같은 날·같은 카드·같은 금액으로 직접 입력한 거래와 카드 알림 거래가 겹치면
--   나중에 들어온 쪽을 '확인 필요'(합계 제외)로 두고, 정리 화면에서 '하나로 합치기' 또는 '둘 다 두기'를 고른다.
-- 여러 번 실행해도 안전하다. 0021 다음에 실행한다.

-- ── 사람별 카드 ──
create table if not exists public.member_cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20 and name = btrim(name) and name not in ('현금', '기타결제')),
  created_at timestamptz not null default now(),
  unique (member_id, name)
);
create index if not exists member_cards_household_idx on public.member_cards (household_id);

alter table public.member_cards enable row level security;
-- 보기: 같은 우리집 / 추가·삭제: 본인 카드만
drop policy if exists member_cards_select on public.member_cards;
create policy member_cards_select on public.member_cards for select to authenticated
  using (household_id in (select public.my_household_ids()));
drop policy if exists member_cards_insert on public.member_cards;
create policy member_cards_insert on public.member_cards for insert to authenticated
  with check (exists (select 1 from public.members m
                      where m.id = member_cards.member_id and m.household_id = member_cards.household_id
                        and m.user_id = auth.uid()));
drop policy if exists member_cards_delete on public.member_cards;
create policy member_cards_delete on public.member_cards for delete to authenticated
  using (exists (select 1 from public.members m where m.id = member_cards.member_id and m.user_id = auth.uid()));
revoke all on public.member_cards from anon;
grant select, insert, delete on public.member_cards to authenticated;

-- ── 중복 표시 ──
alter table public.transactions add column if not exists dup_of uuid references public.transactions (id) on delete set null;

-- 내부용: p_tx와 출처(직접 입력/자동)가 다르고 같은 사람·날짜·결제수단·금액인 지출이 있으면 p_tx를 확인 필요로
create or replace function public.flag_card_duplicate(p_tx uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  tx public.transactions;
  other uuid;
begin
  select * into tx from public.transactions where id = p_tx;
  if not found or tx.kind <> 'expense' or tx.status = 'cancelled' or tx.dup_of is not null
     or tx.payment_method is null or tx.payment_method in ('현금', '기타결제', '온누리상품권') then
    return false;
  end if;
  select o.id into other
  from public.transactions o
  where o.household_id = tx.household_id and o.id <> tx.id and o.source <> tx.source
    and o.member_id is not distinct from tx.member_id
    and o.kind = 'expense' and o.status <> 'cancelled' and o.dup_of is null
    and o.payment_method = tx.payment_method and o.amount = tx.amount and o.tx_date = tx.tx_date
    and not exists (select 1 from public.transactions p where p.dup_of = o.id)
  order by o.created_at
  limit 1;
  if other is null then
    return false;
  end if;
  update public.transactions set status = 'needs_review', dup_of = other where id = tx.id;
  return true;
end;
$$;
revoke all on function public.flag_card_duplicate(uuid) from public, anon, authenticated;

-- 직접 입력 저장 직후 화면에서 부른다 (본인이 직접 입력한 거래만)
create or replace function public.check_manual_duplicate(p_tx uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.transactions t join public.members m on m.id = t.member_id
    where t.id = p_tx and t.source = 'manual' and m.user_id = auth.uid()
  ) then
    return false;
  end if;
  return public.flag_card_duplicate(p_tx);
end;
$$;
revoke all on function public.check_manual_duplicate(uuid) from public, anon;
grant execute on function public.check_manual_duplicate(uuid) to authenticated;

-- 정리 화면: 'merge' = 직접 입력 거래에 알림의 시각·가맹점을 채우고 알림 거래는 지운다 (분류·세부사항·비고는 그대로)
--            'keep'  = 둘 다 둔다 (확인 필요였던 쪽을 원래 상태로)
create or replace function public.resolve_card_duplicate(p_tx uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.transactions;
  o public.transactions;
  m public.transactions;
  a public.transactions;
begin
  select * into f from public.transactions where id = p_tx for update;
  if not found or f.household_id not in (select public.my_household_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if f.dup_of is null or f.status <> 'needs_review' then
    raise exception 'not a duplicate' using errcode = 'P0002';
  end if;
  select * into o from public.transactions where id = f.dup_of for update;

  if p_action = 'keep' then
    update public.transactions
      set dup_of = null,
          status = case when f.source = 'manual' or f.category_id is not null then 'done' else 'unclassified' end
      where id = f.id;
    return 'kept';
  elsif p_action = 'merge' then
    if f.source = 'manual' then m := f; a := o; else m := o; a := f; end if;
    if m.source <> 'manual' or a.source <> 'auto' then
      raise exception 'bad pair' using errcode = '22023';
    end if;
    update public.raw_notifications set transaction_id = m.id where transaction_id = a.id;
    update public.transactions set linked_tx_id = m.id where linked_tx_id = a.id;
    delete from public.transactions where id = a.id;
    -- 알림과 연결됐으니 자동 수집 거래로 (나중에 온 취소 알림이 이 거래를 찾을 수 있게)
    update public.transactions
      set tx_time = a.tx_time, counterparty = a.counterparty, card_or_account = a.card_or_account,
          installment_months = a.installment_months, source = 'auto', dup_of = null,
          status = case when m.status = 'needs_review' then 'done' else m.status end
      where id = m.id;
    return 'merged';
  end if;
  raise exception 'bad action' using errcode = '22023';
end;
$$;
revoke all on function public.resolve_card_duplicate(uuid, text) from public, anon;
grant execute on function public.resolve_card_duplicate(uuid, text) to authenticated;

-- ── 카드 알림 처리: 마지막에 중복 확인을 더한다 (나머지는 0010·이후 그대로) ──
CREATE OR REPLACE FUNCTION public.process_notification(p_raw_id uuid, p_parsed jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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

    -- 같은 사람이 같은 날·같은 카드·같은 금액을 직접 입력해 두었으면 확인 필요로 (0022)
    perform public.flag_card_duplicate(tx);
  end if;

  update public.raw_notifications set result = 'success', transaction_id = tx where id = r.id;
  return 'success';
end;
$function$;

