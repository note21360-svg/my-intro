/**
 * Supabase 환경변수. 값은 Vercel 환경변수(또는 로컬 .env.local)에만 넣는다.
 * 둘 다 브라우저에 공개되는 값이다. 비밀 키는 쓰지 않는다.
 *
 * - NEXT_PUBLIC_SUPABASE_URL              프로젝트 주소
 * - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  공개 키 (sb_publishable_… 또는 예전 anon 키)
 *
 * 가계 주인 이메일은 환경변수가 아니라 DB(app_owner 표)에 있다.
 */

export type PublicSupabaseEnv = { url: string; publishableKey: string };

/** 공개 설정. 아직 넣지 않았으면 null (화면에 '설정 필요' 안내를 띄운다). */
export function getPublicSupabaseEnv(): PublicSupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}
