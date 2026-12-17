/**
 * Supabase 환경변수. 값은 Vercel 환경변수(또는 로컬 .env.local)에만 넣는다. 저장소에 넣지 않는다.
 *
 * - NEXT_PUBLIC_SUPABASE_URL              프로젝트 주소
 * - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  공개 키 (sb_publishable_… 또는 예전 anon 키)
 * - SUPABASE_SECRET_KEY                   서버 전용 키 (sb_secret_… 또는 예전 service_role 키)
 * - HOUSEHOLD_OWNER_EMAIL                 가계 주인 구글 이메일. 이 계정이 처음 로그인하면 가계가 만들어진다
 */

export type PublicSupabaseEnv = { url: string; publishableKey: string };

/** 공개 설정. 아직 넣지 않았으면 null (화면에 '설정 필요' 안내를 띄운다). */
export function getPublicSupabaseEnv(): PublicSupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** 서버 전용 키. 서버 코드에서만 부른다. */
export function getSecretKey(): string | null {
  return process.env.SUPABASE_SECRET_KEY || null;
}

/** 가계 주인 이메일인지. 대소문자·앞뒤 공백을 무시한다. */
export function isOwnerEmail(email: string | null | undefined, ownerEmail = process.env.HOUSEHOLD_OWNER_EMAIL): boolean {
  if (!email || !ownerEmail) return false;
  return email.trim().toLowerCase() === ownerEmail.trim().toLowerCase();
}
