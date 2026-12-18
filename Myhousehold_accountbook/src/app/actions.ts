"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { normalizeNickname } from "@/lib/nickname";
import { createClient } from "@/lib/supabase/server";

/** 구글 로그인 시작: 구글 화면으로 보낸다. 돌아올 곳은 /auth/callback */
export async function signInWithGoogle() {
  const h = await headers();
  const origin =
    h.get("origin") ??
    `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback` },
  });
  if (error || !data.url) redirect("/login?error=start");
  redirect(data.url);
}

/** 로그아웃 */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** 내 닉네임 저장. 행 단위 보안 때문에 내 행만 바뀐다. */
export async function updateNickname(formData: FormData) {
  const nickname = normalizeNickname(formData.get("nickname"));
  if (!nickname) redirect("/settings?error=nickname");

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");

  const { error } = await supabase
    .from("members")
    .update({ display_name: nickname })
    .eq("user_id", userId);
  if (error) redirect("/settings?error=save");
  // 설정은 저장하면 홈으로 돌아간다.
  redirect("/?done=nickname");
}
