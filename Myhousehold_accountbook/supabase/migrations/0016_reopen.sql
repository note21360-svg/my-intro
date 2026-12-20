-- 우리집가계부 0016: 이미 정리한 자동 거래를 다시 분류하기 (2026-12-20, 분류 탭 '거래 분류')
-- 정리 전 상태로 되돌린 뒤, 정리 화면과 같은 함수(review_transaction / review_deposit)로 다시 저장한다.
-- 되돌릴 상태:
--   입금(수입, 또는 수입 아님·환불·정산·이자로 제외된 입금) → 수입 확인 대기
--   계좌 출금(결제수단이 '…계좌')                              → 확인 필요
--   카드 결제                                                  → 미분류
-- 환불·정산 연결은 풀리고, 줄였던 지출 금액은 트리거가 되돌린다. 취소된 거래는 되돌리지 않는다.

create or replace function public.reopen_transaction(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx public.transactions;
  is_deposit boolean;
begin
  select * into tx from public.transactions
   where id = p_id and household_id in (select public.my_household_ids())
   for update;
  if not found or tx.source <> 'auto' or tx.status = 'cancelled' then
    raise exception 'cannot reopen' using errcode = '22023';
  end if;
  if tx.status <> 'done' then
    return 'pending'; -- 이미 정리 전 상태
  end if;

  is_deposit := tx.kind = 'income'
    or (tx.kind = 'excluded' and tx.exclude_reason in ('not_income', 'refund', 'settlement', 'interest'));

  if is_deposit then
    update public.transactions
       set kind = 'income', exclude_reason = null, linked_tx_id = null, category_id = null,
           count_as_prev_month = false, status = 'income_pending'
     where id = tx.id;
  elsif coalesce(tx.payment_method, '') like '%계좌' then
    update public.transactions
       set kind = 'expense', exclude_reason = null, category_id = null, status = 'needs_review'
     where id = tx.id;
  else
    update public.transactions
       set kind = 'expense', exclude_reason = null, category_id = null, status = 'unclassified'
     where id = tx.id;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.reopen_transaction(uuid) from public, anon;
grant execute on function public.reopen_transaction(uuid) to authenticated;
