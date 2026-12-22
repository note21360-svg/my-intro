-- 0020: 아내 연결 적용 (PRD 12장 4단계, 9장)
-- 관리자가 설정에서 '아내 연결 적용'을 누르면 한 번에:
--   1) 임시 분류 생활비(기타)를 숨긴다 — 새 거래에는 못 쓰고, 과거 기록·과거 달 합계는 그대로.
--   2) 생활비(기타)로 보내던 받는 곳 규칙을 '지출 제외 – 우리집 내 이체'로 바꾼다.
--   3) (입력하면) 아내 이름이 들어간 카카오뱅크 출금을 '지출 제외 – 우리집 내 이체'로 하는 규칙을 만든다.
-- 이미 정리된 거래는 바꾸지 않는다. 한 번 적용하면 되돌리지 않는다(생활비(기타) 다시 보이기도 막음).

-- ── 제외 사유에 '우리집 내 이체' 추가 ──
alter table public.transactions drop constraint if exists transactions_exclude_reason_check;
alter table public.transactions add constraint transactions_exclude_reason_check
  check (exclude_reason in ('card_bill', 'own_transfer', 'household_transfer', 'cash_withdrawal', 'voucher_purchase', 'not_income', 'other',
                            'refund', 'settlement', 'interest'));
alter table public.classify_rules drop constraint if exists classify_rules_exclude_reason_check;
alter table public.classify_rules add constraint classify_rules_exclude_reason_check
  check (exclude_reason in ('card_bill', 'own_transfer', 'household_transfer', 'cash_withdrawal', 'voucher_purchase', 'other'));

-- ── 연결 시각 ──
alter table public.households add column if not exists spouse_linked_at timestamptz;

-- ── 연결 후에는 임시 분류를 다시 보이게 할 수 없다 ──
create or replace function public.categories_keep_temp_hidden()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_temporary and not new.is_hidden
     and exists (select 1 from public.households h where h.id = new.household_id and h.spouse_linked_at is not null) then
    raise exception '아내 연결 후에는 임시 분류를 쓸 수 없어요' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists categories_keep_temp_hidden on public.categories;
create trigger categories_keep_temp_hidden before insert or update on public.categories
  for each row execute function public.categories_keep_temp_hidden();

-- ── 아내 연결 적용 ──
-- 돌려주는 값: 바뀐 규칙 수(아내 이름 규칙 포함)
create or replace function public.apply_spouse_link(p_spouse_name text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household uuid;
  v_member uuid;
  v_name text := nullif(btrim(coalesce(p_spouse_name, '')), '');
  v_count integer := 0;
  n integer;
begin
  if not public.am_i_admin() then
    raise exception '관리자만 할 수 있어요' using errcode = '42501';
  end if;
  select household_id, id into v_household, v_member from public.members where user_id = auth.uid();

  -- 같은 우리집을 동시에 두 번 누르지 않도록 잠근다
  perform 1 from public.households where id = v_household and spouse_linked_at is null for update;
  if not found then
    raise exception '이미 적용됨' using errcode = '23505';
  end if;
  if (select count(*) from public.members where household_id = v_household) < 2 then
    raise exception '구성원 없음' using errcode = 'P0002';
  end if;
  if v_name is not null and char_length(v_name) > 50 then
    raise exception '이름 길이' using errcode = '22023';
  end if;

  update public.households set spouse_linked_at = now() where id = v_household;

  -- 1) 임시 분류 숨김
  update public.categories set is_hidden = true where household_id = v_household and is_temporary;

  -- 2) 생활비(기타)로 보내던 규칙 → 지출 제외(우리집 내 이체)
  update public.classify_rules r
  set action = 'exclude', exclude_reason = 'household_transfer', category_id = null
  from public.categories c
  where r.household_id = v_household and r.action = 'category' and c.id = r.category_id and c.is_temporary;
  get diagnostics n = row_count;
  v_count := v_count + n;

  -- 3) 아내 이름 받는 곳 규칙
  if v_name is not null then
    insert into public.classify_rules (household_id, kind, pattern, action, exclude_reason, created_by)
    values (v_household, 'receiver', v_name, 'exclude', 'household_transfer', v_member)
    on conflict (household_id, kind, pattern) do update
      set action = 'exclude', exclude_reason = 'household_transfer', category_id = null;
    v_count := v_count + 1;
  end if;

  return v_count;
end;
$$;
revoke all on function public.apply_spouse_link(text) from public, anon;
grant execute on function public.apply_spouse_link(text) to authenticated;

-- ── 저녁 정리: 제외 사유에 '우리집 내 이체' 허용 (0012 본문과 같고 사유 목록만 다름) ──
CREATE OR REPLACE FUNCTION public.review_transaction_core(p_id uuid, p_action text, p_category uuid DEFAULT NULL::uuid, p_detail text DEFAULT NULL::text, p_memo text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_prev_month boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    if p_reason is null or p_reason not in ('card_bill', 'own_transfer', 'household_transfer', 'cash_withdrawal', 'voucher_purchase', 'other') then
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
$function$

;
