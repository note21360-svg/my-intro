// 서버 전용 키를 쓰는 Supabase 클라이언트. 행 단위 보안을 건너뛰므로
// 반드시 서버 코드(route handler, server action)에서만 쓰고, 화면 코드에서 import하지 않는다.

import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv, getSecretKey } from "./env";

export function createAdminClient() {
  const env = getPublicSupabaseEnv();
  const secret = getSecretKey();
  if (!env || !secret) throw new Error("Supabase 서버 전용 키가 없습니다");
  return createClient(env.url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
