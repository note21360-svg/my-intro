"use server";
// 확인 필요 › 직접 입력과 카드 알림이 겹친 거래: 하나로 합치기 / 둘 다 두기. 검사는 DB 함수가 한다.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function resolveDuplicate(formData: FormData) {
  const id = formData.get("id");
  const action = formData.get("action");
  if (typeof id !== "string" || !UUID.test(id) || (action !== "merge" && action !== "keep")) redirect("/review");
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_card_duplicate", { p_tx: id, p_action: action });
  if (error) {
    console.error("중복 처리 실패", error.code ?? "unknown");
    redirect("/review?done=dup_fail#check");
  }
  revalidatePath("/review");
  revalidatePath("/");
  revalidatePath("/calendar");
  redirect(`/review?done=${action === "merge" ? "dup_merged" : "dup_kept"}#check`);
}
