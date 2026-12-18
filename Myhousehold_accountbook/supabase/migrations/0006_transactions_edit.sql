-- 우리집가계부 0006: 거래 수정·삭제 (PRD 8.7 달력에서)
-- 여러 번 실행해도 안전하다. 0005 다음에 실행한다.

-- 고친 시각 자동 기록
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists transactions_touch_updated_at on public.transactions;
create trigger transactions_touch_updated_at
  before update on public.transactions
  for each row execute function public.touch_updated_at();

-- 수정: 같은 우리집 거래. 종류(지출/수입), 소유 구성원, 출처는 바꿀 수 없다(칸 권한으로 막음).
drop policy if exists transactions_update on public.transactions;
create policy transactions_update on public.transactions
  for update to authenticated
  using (household_id in (select public.my_household_ids()))
  with check (household_id in (select public.my_household_ids()));

-- 삭제: 직접 입력한 거래만. 자동 수집 거래는 원본 보존을 위해 지우지 않는다(취소·제외로 처리).
drop policy if exists transactions_delete_manual on public.transactions;
create policy transactions_delete_manual on public.transactions
  for delete to authenticated
  using (household_id in (select public.my_household_ids()) and source = 'manual');

grant update (amount, tx_date, payment_method, category_id, detail, memo, count_as_prev_month)
  on public.transactions to authenticated;
grant delete on public.transactions to authenticated;
