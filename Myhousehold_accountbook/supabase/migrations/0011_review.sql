-- 우리집가계부 0011: 저녁 정리 화면 (PRD 8.3)
-- 정리할 것: 미분류 지출, 수입 확인 대기, 확인 필요(규칙 없는 출금 거래 + 해석 실패·원거래 없는 취소 알림)
-- 거래의 종류(지출/수입/제외)는 화면에서 직접 못 바꾸므로(0006 칸 권한), 정해진 동작만 하는 함수로 처리한다.
-- 여러 번 실행해도 안전하다. 0010 다음에 실행한다.

-- '수입 아님'(PRD 6장 보낸 사람 규칙): 입금이지만 급여가 아닌 것 → 제외 거래, 사유 not_income
alter table public.transactions drop constraint if exists transactions_exclude_reason_check;
alter table public.transactions add constraint transactions_exclude_reason_check
  check (exclude_reason in ('card_bill', 'own_transfer', 'cash_withdrawal', 'voucher_purchase', 'not_income', 'other'));

-- ── 거래 정리 ──
-- p_action
--   classify   : 미분류·확인 필요 지출 → 소분류 지정, 완료
--   exclude    : 미분류·확인 필요 지출 → 지출 제외(사유), 완료
--   income     : 수입 확인 대기 → 수입(급여), 완료. p_prev_month = '전달 수입으로 처리'
--   not_income : 수입 확인 대기 → 수입 아님(제외), 완료
--   ignore     : 확인 필요 거래 → 거래를 지우고 원본 알림은 '무시됨' (원문은 남는다)
create or replace function public.review_transaction(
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
security definer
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

revoke all on function public.review_transaction(uuid, text, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.review_transaction(uuid, text, uuid, text, text, text, boolean) to authenticated;

-- ── 알림 정리 (거래가 없는 '실패' 알림) ──
-- p_action
--   ignore : '무시됨'으로 (원문은 남는다)
--   link   : 직접 입력으로 만든 거래(p_tx)를 이 알림에 연결하고 '성공'으로
create or replace function public.review_notification(p_raw uuid, p_action text, p_tx uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.raw_notifications;
begin
  select * into r from public.raw_notifications x
  where x.id = p_raw and x.household_id in (select public.my_household_ids())
  for update;
  if not found then
    raise exception '알림 없음' using errcode = '42501';
  end if;
  if r.result <> 'failed' or r.transaction_id is not null then
    raise exception '정리할 알림이 아님' using errcode = '22023';
  end if;

  if p_action = 'ignore' then
    update public.raw_notifications set result = 'ignored', note = '정리 화면에서 무시' where id = r.id;
  elsif p_action = 'link' then
    if not exists (select 1 from public.transactions t where t.id = p_tx and t.household_id = r.household_id) then
      raise exception '거래 없음' using errcode = '42501';
    end if;
    update public.raw_notifications set result = 'success', transaction_id = p_tx, note = '정리 화면에서 직접 등록' where id = r.id;
  else
    raise exception '모르는 동작' using errcode = '22023';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.review_notification(uuid, text, uuid) from public, anon;
grant execute on function public.review_notification(uuid, text, uuid) to authenticated;
