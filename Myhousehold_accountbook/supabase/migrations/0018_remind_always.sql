-- 0018: 22시 정리 알림을 정리할 항목이 0건이어도 보낸다 (0건이면 '정리할 거래가 없어요' 문구).
-- 0013의 claim_reminders에서 '대기 1건 이상' 조건만 뺐다.

create or replace function public.claim_reminders(p_secret text)
returns table (sub_id uuid, endpoint text, p256dh text, auth text, pending integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Seoul';
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_hour int := extract(hour from now() at time zone 'Asia/Seoul')::int;
begin
  if not public.remind_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  with due as (
    update public.members m
       set last_reminded_on = v_today
     where m.notify_enabled
       and extract(hour from m.notify_time)::int = v_hour
       and (m.last_reminded_on is null or m.last_reminded_on < v_today)
       and exists (select 1 from public.push_subscriptions s where s.member_id = m.id)
    returning m.id, m.household_id
  )
  select s.id, s.endpoint, s.p256dh, s.auth, public.pending_review_count(d.household_id)
    from due d
    join public.push_subscriptions s on s.member_id = d.id;
end;
$$;
revoke all on function public.claim_reminders(text) from public;
grant execute on function public.claim_reminders(text) to anon, authenticated;
