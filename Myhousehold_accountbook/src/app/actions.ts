"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseSavingInput } from "@/lib/entry";
import { SELF_NAME_MAX, normalizeName, normalizeNickname } from "@/lib/nickname";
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

/** 월 저축액 저장 (PRD 8.5: 설정값, 기본 1,500,000원). 예산은 화면을 열 때마다 다시 계산된다. */
export async function updateMonthlySaving(formData: FormData) {
  const saving = parseSavingInput(formData.get("monthly_saving"));
  if (saving === null) redirect("/settings?error=saving");

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");
  const { data: me } = await supabase.from("members").select("household_id").eq("user_id", userId).maybeSingle<{ household_id: string }>();
  if (!me) redirect("/login");

  const { error } = await supabase.from("households").update({ monthly_saving: saving }).eq("id", me.household_id);
  if (error) redirect("/settings?error=save");
  redirect("/?done=saving");
}

/** 본인 이름 저장 (PRD 6.1·6.3: 내 계좌 간 이체 판별용). 비우면 판별하지 않는다. */
export async function updateSelfName(formData: FormData) {
  const raw = formData.get("self_name");
  const blank = typeof raw === "string" && raw.trim() === "";
  const name = blank ? null : normalizeName(raw, SELF_NAME_MAX);
  if (!blank && !name) redirect("/settings?error=self_name");

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");

  const { error } = await supabase.from("members").update({ self_name: name }).eq("user_id", userId);
  if (error) redirect("/settings?error=save");
  redirect("/?done=self_name");
}
