"use server";
// 설정 › 내 카드: 본인 카드만 추가·삭제한다 (DB 행 단위 보안이 한 번 더 막는다).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeCardName } from "@/lib/cards";
import { createClient } from "@/lib/supabase/server";

async function me() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { data } = await supabase
    .from("members")
    .select("id, household_id")
    .eq("user_id", claims?.claims.sub ?? "")
    .maybeSingle<{ id: string; household_id: string }>();
  return { supabase, me: data };
}

export async function addCard(formData: FormData) {
  const name = normalizeCardName(formData.get("name"));
  if (!name) redirect("/settings?error=card_name#cards");
  const { supabase, me: m } = await me();
  if (!m) redirect("/settings?error=save#cards");
  const { error } = await supabase.from("member_cards").insert({ household_id: m.household_id, member_id: m.id, name });
  if (error) {
    if (error.code === "23505") redirect("/settings?error=card_dup#cards");
    console.error("카드 추가 실패", error.code ?? "unknown");
    redirect("/settings?error=save#cards");
  }
  revalidatePath("/settings");
  revalidatePath("/entry");
  redirect("/settings?error=card_ok#cards");
}

export async function removeCard(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) redirect("/settings#cards");
  const { supabase, me: m } = await me();
  if (!m) redirect("/settings?error=save#cards");
  const { error } = await supabase.from("member_cards").delete().eq("id", id).eq("member_id", m.id);
  if (error) {
    console.error("카드 삭제 실패", error.code ?? "unknown");
    redirect("/settings?error=save#cards");
  }
  revalidatePath("/settings");
  revalidatePath("/entry");
  redirect("/settings?error=card_removed#cards");
}
