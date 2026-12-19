-- 우리집가계부 0010: 해석된 알림을 거래로 저장 (PRD 5.5, 5.6, CLAUDE.md 7·10·11·13·14)
-- 흐름: 수집 주소가 원문을 먼저 저장(ingest_notification) → 화면 쪽 해석기가 읽은 결과(JSON)를 넘김
--       → apply_parsed_notification이 토큰을 다시 확인하고 거래로 바꾼다. 거래 저장이 실패해도 원문은 남는다.
-- 카드사 이름(결제수단)은 해석 결과에 담겨 오므로, 새 카드를 붙여도 이 파일은 바꾸지 않는다.
-- 여러 번 실행해도 안전하다. 0009 다음에 실행한다.

-- ── 원본 알림: 해석 결과와 처리 메모 ──
alter table public.raw_notifications add column if not exists parsed jsonb;          -- 해석기가 읽은 값
alter table public.raw_notifications add column if not exists note text
  check (char_length(note) <= 200);                                                  -- 결과 이유 (예: 원거래를 찾지 못한 취소)
-- 보기 권한은 0008의 표 전체 select에 포함된다.

create index if not exists transactions_household_card_idx
  on public.transactions (household_id, card_or_account, amount, tx_date);

-- ── 처리 함수 (내부용: 누구에게도 실행 권한을 주지 않는다) ──
-- 돌려주는 값: success / duplicate / ignored / failed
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

-- ── 수집 주소용: 토큰을 다시 확인하고, 그 기기가 방금 넣은 '대기' 알림만 처리한다 ──
create or replace function public.apply_parsed_notification(p_token text, p_raw_id uuid, p_parsed jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  dev uuid;
  res text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' or p_parsed is null or jsonb_typeof(p_parsed) <> 'object' then
    return null;
  end if;

  select t.id into dev
  from public.device_tokens t
  where t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and t.revoked_at is null;
  if not found then
    return null;
  end if;

  if not exists (
    select 1 from public.raw_notifications x
    where x.id = p_raw_id and x.device_token_id = dev and x.result = 'pending'
  ) then
    return null;
  end if;

  begin
    res := public.process_notification(p_raw_id, p_parsed);
  exception when others then
    -- 거래 저장이 깨져도 원문은 남기고 확인 필요로 (오류 내용은 남기지 않음: 원문이 섞일 수 있음)
    update public.raw_notifications set result = 'failed', note = '저장 중 오류', parsed = p_parsed where id = p_raw_id;
    res := 'failed';
  end;
  return res;
end;
$$;

revoke all on function public.apply_parsed_notification(text, uuid, jsonb) from public;
grant execute on function public.apply_parsed_notification(text, uuid, jsonb) to anon, authenticated;
