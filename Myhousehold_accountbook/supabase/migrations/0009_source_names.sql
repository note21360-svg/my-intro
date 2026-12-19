-- 우리집가계부 0009: 출처 이름을 '<회사>_<받는 방법>' 규칙으로 넓힌다 (새 카드를 DB 변경 없이 추가)
-- 예: hyundai_sms, hyundai_push, samsung_kakao, woori_push, kakaobank_push, (나중에) hana_sms
-- 받는 방법: sms(문자), push(앱 알림), kakao(카카오톡). 화면 쪽 목록: src/lib/sources.ts
-- 해석기가 없는 출처도 원문은 저장하고, 해석은 '확인 필요'로 간다. 여러 번 실행해도 안전하다. 0008 다음에 실행한다.

alter table public.raw_notifications drop constraint if exists raw_notifications_source_check;
alter table public.raw_notifications add constraint raw_notifications_source_check
  check (source = 'unknown' or source ~ '^[a-z][a-z0-9]{1,19}_(sms|push|kakao)$');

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
  src text := case when p_source ~ '^[a-z][a-z0-9]{1,19}_(sms|push|kakao)$' then p_source else 'unknown' end;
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
