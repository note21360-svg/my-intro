"use server";

// 자동 분류 규칙 저장·삭제 (PRD 6장). 이름·금액은 서버 로그에 남기지 않는다.

import { revalidatePath } from "next/cache";
import { RULE_ERRORS, parseRule } from "@/lib/rules";
import { createClient } from "@/lib/supabase/server";

export type RuleState = { error: string | null; saved: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function saveRule(_prev: RuleState, fd: FormData): Promise<RuleState> {
  const parsed = parseRule((k) => fd.get(k));
  if (!parsed.ok) return { error: RULE_ERRORS[parsed.error], saved: false };
  const v = parsed.value;
  const supabase = await createClient();
  const fields = {
    pattern: v.pattern,
    action: v.action,
    category_id: v.categoryId,
    exclude_reason: v.reason,
  };

  let error;
  if (v.id) {
    ({ error } = await supabase.from("classify_rules").update(fields).eq("id", v.id));
  } else {
    const { data: claims } = await supabase.auth.getClaims();
    const { data: me } = await supabase
      .from("members")
      .select("id, household_id")
      .eq("user_id", claims?.claims.sub ?? "")
      .maybeSingle<{ id: string; household_id: string }>();
    if (!me) return { error: "우리집에 등록되지 않은 계정이에요.", saved: false };
    ({ error } = await supabase
      .from("classify_rules")
      .insert({ ...fields, household_id: me.household_id, kind: v.kind, created_by: me.id }));
  }
  if (error) {
    console.error("규칙 저장 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "23505"
          ? "같은 종류에 같은 글자의 규칙이 이미 있어요. 그 규칙을 고쳐 주세요."
          : error.code === "23514"
            ? "고른 분류를 쓸 수 없어요."
            : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
      saved: false,
    };
  }
  revalidatePath("/settings/rules");
  return { error: null, saved: true };
}

export async function deleteRule(_prev: RuleState, fd: FormData): Promise<RuleState> {
  const id = fd.get("id");
  if (typeof id !== "string" || !UUID.test(id)) return { error: "잘못된 규칙이에요.", saved: false };
  const supabase = await createClient();
  const { error } = await supabase.from("classify_rules").delete().eq("id", id);
  if (error) {
    console.error("규칙 삭제 실패", error.code ?? "unknown");
    return { error: "지우지 못했어요.", saved: false };
  }
  revalidatePath("/settings/rules");
  return { error: null, saved: true };
}
