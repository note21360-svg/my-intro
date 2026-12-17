// 구글 로그인 후 돌아오는 곳.
// 1) 로그인 코드를 세션으로 바꾼다.
// 2) 이미 가계 구성원이면 첫 화면으로.
// 3) 구성원이 아니고 가계 주인 이메일이면 가계를 만든다(첫 로그인).
// 4) 둘 다 아니면 로그아웃시키고 '등록되지 않은 계정' 안내.
// 로그에는 이메일·이름을 남기지 않는다.

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isOwnerEmail } from "@/lib/supabase/env";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const toLogin = (error: string) => NextResponse.redirect(`${origin}/login?error=${error}`);

  const code = searchParams.get("code");
  if (!code) return toLogin("auth");

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return toLogin("auth");

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return toLogin("auth");

  const { data: member } = await supabase
    .from("members")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!member) {
    if (!isOwnerEmail(user.email)) {
      await supabase.auth.signOut();
      return toLogin("not_allowed");
    }
    try {
      const admin = createAdminClient();
      const name =
        (user.user_metadata?.full_name as string | undefined) ??
        (user.user_metadata?.name as string | undefined) ??
        null;
      const { error } = await admin.rpc("bootstrap_owner_household", {
        p_user_id: user.id,
        p_email: user.email,
        p_display_name: name,
      });
      if (error) throw new Error(error.code ?? "rpc");
    } catch (e) {
      console.error("가계 생성 실패", e instanceof Error ? e.message : "unknown");
      return toLogin("setup");
    }
  }

  return NextResponse.redirect(`${origin}/`);
}
