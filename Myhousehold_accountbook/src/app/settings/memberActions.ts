"use server";
// 구성원 초대 (PRD 12장 4단계). 관리자만 할 수 있고, 검사는 DB 함수가 한 번 더 한다.
// 로그에는 이메일을 남기지 않는다.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeEmail } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";

export async function inviteMember(formData: FormData) {
  const email = normalizeEmail(formData.get("email"));
  if (!email) redirect("/settings?error=invite_format#members");

  const supabase = await createClient();
  const { error } = await supabase.rpc("invite_member", { p_email: email });
  if (error) {
    const key = error.code === "23505" ? "invite_dup" : error.code === "42501" ? "invite_admin" : error.code === "22023" ? "invite_format" : "save";
    if (key === "save") console.error("초대 실패", error.code ?? "unknown");
    redirect(`/settings?error=${key}#members`);
  }
  revalidatePath("/settings");
  redirect("/settings?error=invite_ok#members");
}

export async function cancelInvite(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) redirect("/settings");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_invite", { p_id: id });
  if (error) {
    console.error("초대 취소 실패", error.code ?? "unknown");
    redirect("/settings?error=save#members");
  }
  revalidatePath("/settings");
  redirect("/settings?error=invite_cancel#members");
}

const NAME_MAX = 50;

export async function applySpouseLink(formData: FormData) {
  if (formData.get("confirm") !== "yes") redirect("/settings?error=link_confirm#spouse");
  const raw = formData.get("spouse_name");
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (name.length > NAME_MAX) redirect("/settings?error=link_name#spouse");

  const supabase = await createClient();
  const { error } = await supabase.rpc("apply_spouse_link", { p_spouse_name: name || null });
  if (error) {
    const key =
      error.code === "23505" ? "link_done" : error.code === "P0002" ? "link_member" : error.code === "42501" ? "invite_admin" : error.code === "22023" ? "link_name" : "save";
    if (key === "save") console.error("아내 연결 실패", error.code ?? "unknown");
    redirect(`/settings?error=${key}#spouse`);
  }
  revalidatePath("/", "layout");
  redirect("/settings?error=link_ok#spouse");
}
