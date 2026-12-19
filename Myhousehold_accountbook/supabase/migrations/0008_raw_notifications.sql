-- 우리집가계부 0008: 원본 알림 저장 (PRD 9장 '원본 알림', 2장 원칙 4, CLAUDE.md 13)
-- 수집 주소(/api/ingest)가 받은 알림 원문을 결과와 상관없이 모두 저장한다.
-- 수집 주소는 로그인이 없으므로, 기기 토큰을 확인하는 함수(ingest_notification) 하나로만 넣는다.
-- 토큰 원래 값은 함수 안에서 바로 해시로 바꿔 비교하고, 어디에도 저장하지 않는다.
-- 여러 번 실행해도 안전하다. 0007 다음에 실행한다.

create table if not exists public.raw_notifications (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id),
  device_token_id uuid not null references public.device_tokens (id),
  source text not null check (source in ('hyundai_sms', 'samsung_kakao', 'woori_push', 'kakaobank_push', 'unknown')),
  title text check (char_length(title) <= 500),
  body text check (char_length(body) <= 4000),
  received_at timestamptz not null default now(),                  -- 서버가 받은 시각
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'), -- 같은 원문 찾기용 (출처+제목+본문)
  result text not null default 'pending'
    check (result in ('pending', 'success', 'failed', 'duplicate', 'ignored')), -- 대기/성공/실패/중복/무시
  transaction_id uuid references public.transactions (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists raw_notifications_household_received_idx
  on public.raw_notifications (household_id, received_at desc);
create index if not exists raw_notifications_household_hash_idx
  on public.raw_notifications (household_id, content_hash);

alter table public.raw_notifications enable row level security;

-- 보기: 같은 우리집 알림만. 화면에서 넣기·고치기·지우기는 없음(원본 보존).
drop policy if exists raw_notifications_select on public.raw_notifications;
create policy raw_notifications_select on public.raw_notifications
  for select to authenticated
  using (household_id in (select public.my_household_ids()));

revoke all on public.raw_notifications from anon, authenticated;
grant select on public.raw_notifications to authenticated;

-- ── 수집 함수: 토큰이 맞을 때만 원문을 저장하고 새 알림 id를 돌려준다. 틀리면 null. ──
create or replace function public.ingest_notification(
  p_token text,
  p_source text,
  p_title text,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  new_id uuid;
  src text := case when p_source in ('hyundai_sms', 'samsung_kakao', 'woori_push', 'kakaobank_push')
                   then p_source else 'unknown' end;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;

  select t.id, t.household_id, t.member_id into d
  from public.device_tokens t
  where t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and t.revoked_at is null;
  if not found then
    return null;
  end if;

  if coalesce(p_title, '') = '' and coalesce(p_body, '') = '' then
    raise exception 'empty notification' using errcode = '22023';
  end if;

  update public.device_tokens set last_seen_at = now() where id = d.id;

  insert into public.raw_notifications (household_id, member_id, device_token_id, source, title, body, content_hash)
  values (
    d.household_id, d.member_id, d.id, src,
    nullif(p_title, ''), nullif(p_body, ''),
    encode(extensions.digest(src || E'\n' || coalesce(p_title, '') || E'\n' || coalesce(p_body, ''), 'sha256'), 'hex')
  )
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.ingest_notification(text, text, text, text) from public;
grant execute on function public.ingest_notification(text, text, text, text) to anon, authenticated;
