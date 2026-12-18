"use server";

// 수동 입력 저장. 금액·이름은 서버 로그에 남기지 않는다.

import { redirect } from "next/navigation";
import { ENTRY_ERRORS, parseEntry } from "@/lib/entry";
import { createClient } from "@/lib/supabase/server";

export type EntryState = { error: string | null };

export async function saveEntry(_prev: EntryState, formData: FormData): Promise<EntryState> {
  const parsed = parseEntry((k) => formData.get(k));
  if (!parsed.ok) return { error: ENTRY_ERRORS[parsed.error] };
  const v = parsed.value;

  const supabase = await createClient();
  const { data: me } = await supabase
    .from("members")
    .select("id, household_id")
    .maybeSingle<{ id: string; household_id: string }>();
  if (!me) return { error: "우리집에 등록되지 않은 계정이에요." };

  let categoryId = v.categoryId;
  if (v.kind === "income") {
    // 수입은 급여만(PRD 7장)
    const { data: salary } = await supabase
      .from("categories")
      .select("id")
      .eq("kind", "income")
      .eq("name", "급여")
      .not("parent_id", "is", null)
      .maybeSingle<{ id: string }>();
    if (!salary) return { error: "급여 분류를 찾지 못했어요." };
    categoryId = salary.id;
  }

  const { error } = await supabase.from("transactions").insert({
    household_id: me.household_id,
    member_id: me.id,
    kind: v.kind,
    amount: v.amount,
    tx_date: v.date,
    payment_method: v.paymentMethod,
    category_id: categoryId,
    detail: v.detail,
    memo: v.memo,
    status: "done",
    source: "manual",
    count_as_prev_month: v.countAsPrevMonth,
  });
  if (error) {
    console.error("수동 입력 저장 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "23514"
          ? "고른 분류를 쓸 수 없어요. 숨긴 분류인지 확인해 주세요."
          : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
    };
  }

  redirect(`/?done=${v.kind}`);
}
