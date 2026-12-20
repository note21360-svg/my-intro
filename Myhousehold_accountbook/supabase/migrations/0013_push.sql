-- 우리집가계부 0013: 정리 알림(웹 푸시) — PRD 8.3, 11장
-- - 구성원마다 알림 시각(정시 단위)과 사용 여부를 따로 둔다 (members.notify_time, notify_enabled).
-- - Supabase 예약 실행(pg_cron)이 매시 정각에 앱의 /api/cron/remind 를 부른다 (pg_net).
--   Vercel 무료 요금제 크론은 하루 1번이라 구성원별 시각을 못 맞추므로 이 방식을 쓴다 (2026-12-20 결정).
-- - 예약 실행용 비밀값은 DB 안에서 만들어 Vault에만 둔다. 저장소·Vercel에는 없다.
-- - 정리할 항목이 1건 이상인 구성원에게만, 하루 1번만 보낸다.
-- 여러 번 실행해도 안전하다.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ── 구독(기기별 푸시 받는 주소) ─────────────────────────
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  device_label text check (char_length(device_label) <= 60),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_member_idx on public.push_subscriptions (member_id);

alter table public.push_subscriptions enable row level security;

-- 보기·지우기: 내 구독만. 넣기는 save_push_subscription 으로만.
drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated
  using (member_id in (select id from public.members where user_id = auth.uid()));
drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated
  using (member_id in (select id from public.members where user_id = auth.uid()));

revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- 오늘 이미 보냈는지 (한국 날짜)
alter table public.members add column if not exists last_reminded_on date;

-- 알림 시각은 정시만 (매시 정각에 확인하므로)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'members_notify_time_hour_check') then
    update public.members set notify_time = date_trunc('hour', notify_time::interval)::time
      where notify_time <> date_trunc('hour', notify_time::interval)::time;
    alter table public.members add constraint members_notify_time_hour_check
      check (notify_time = date_trunc('hour', notify_time::interval)::time);
  end if;
end $$;

-- ── 이 기기 구독 저장 (같은 주소면 덮어쓴다) ──────────────
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_label text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.members%rowtype;
  v_id uuid;
begin
  select * into m from public.members where user_id = auth.uid();
  if not found then raise exception 'not a member' using errcode = '42501'; end if;

  insert into public.push_subscriptions (household_id, member_id, endpoint, p256dh, auth, device_label)
  values (m.household_id, m.id, p_endpoint, p_p256dh, p_auth, nullif(left(trim(coalesce(p_label, '')), 60), ''))
  on conflict (endpoint) do update
    set household_id = excluded.household_id,
        member_id = excluded.member_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        device_label = excluded.device_label
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ── 정리 대기 건수 (대시보드 '정리 대기'와 같은 기준) ──────
create or replace function public.pending_review_count(p_household uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (
    (select count(*) from public.transactions t
      where t.household_id = p_household and t.status in ('unclassified', 'income_pending', 'needs_review'))
    + (select count(*) from public.raw_notifications r
      where r.household_id = p_household and r.result = 'failed' and r.transaction_id is null)
  )::integer
$$;
revoke all on function public.pending_review_count(uuid) from public, anon, authenticated;

-- 예약 실행 비밀값 확인
create or replace function public.remind_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_secret is not null and length(p_secret) = 64 and p_secret = (
    select decrypted_secret from vault.decrypted_secrets where name = 'remind_cron_secret' limit 1
  ), false)
$$;
revoke all on function public.remind_secret_ok(text) from public, anon, authenticated;

-- ── 지금 보낼 대상 가져오기 (가져가면서 '오늘 보냄'으로 표시) ──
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
       and public.pending_review_count(m.household_id) > 0
    returning m.id, m.household_id
  )
  select s.id, s.endpoint, s.p256dh, s.auth, public.pending_review_count(d.household_id)
    from due d
    join public.push_subscriptions s on s.member_id = d.id;
end;
$$;
revoke all on function public.claim_reminders(text) from public;
grant execute on function public.claim_reminders(text) to anon, authenticated;

-- ── 보낸 결과 기록: 성공은 시각 기록, 없어진 주소(404/410)는 지운다 ──
create or replace function public.report_reminders(p_secret text, p_sent uuid[], p_gone uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.remind_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.push_subscriptions set last_sent_at = now() where id = any (coalesce(p_sent, '{}'));
  delete from public.push_subscriptions where id = any (coalesce(p_gone, '{}'));
end;
$$;
revoke all on function public.report_reminders(text, uuid[], uuid[]) from public;
grant execute on function public.report_reminders(text, uuid[], uuid[]) to anon, authenticated;

-- ── 예약 실행 비밀값 (DB 안에서 생성, 값은 어디에도 출력하지 않는다) ──
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'remind_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'remind_cron_secret',
      '정리 알림 예약 실행용 (pg_cron → /api/cron/remind)');
  end if;
end $$;

-- ── 매시 정각 실행 (UTC 정각 = 한국 정각) ─────────────────
select cron.schedule(
  'remind-hourly',
  '0 * * * *',
  $job$
  select net.http_post(
    url := 'https://myhousehold-accountbook.vercel.app/api/cron/remind',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'remind_cron_secret' limit 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $job$
);
