// 구글 로그인 후 돌아오는 곳.
// 1) 로그인 코드를 세션으로 바꾼다.
// 2) claim_household(): 이미 구성원이면 그 우리집, 관리자의 첫 로그인이면 우리집을 만든다(DB 함수).
// 3) 둘 다 아니면 로그아웃시키고 '등록되지 않은 계정' 안내.
// 로그에는 이메일·이름을 남기지 않는다.

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const toLogin = (error: string) => NextResponse.redirect(`${origin}/login?error=${error}`);

  const code = searchParams.get("code");
  if (!code) return toLogin("auth");

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return toLogin("auth");

  const { data: householdId, error } = await supabase.rpc("claim_household");
  if (error) {
    console.error("우리집 확인 실패", error.code ?? "unknown");
    return toLogin("setup");
  }
  if (!householdId) {
    await supabase.auth.signOut();
    return toLogin("not_allowed");
  }

  return NextResponse.redirect(`${origin}/`);
}
