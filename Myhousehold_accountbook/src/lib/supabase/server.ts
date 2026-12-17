// 서버 화면·서버 동작용 Supabase 클라이언트. 로그인한 사용자 권한으로 동작한다(행 단위 보안 적용).

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicSupabaseEnv } from "./env";

export async function createClient() {
  const env = getPublicSupabaseEnv();
  if (!env) throw new Error("Supabase 환경변수가 없습니다");
  const cookieStore = await cookies();

  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // 서버 화면(읽기 전용)에서 불리면 쿠키를 쓸 수 없다. 세션 갱신은 proxy가 맡는다.
        }
      },
    },
  });
}
