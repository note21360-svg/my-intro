"use server";

// 저녁 정리 저장. 금액·이름은 서버 로그에 남기지 않는다 (오류 코드만).

import { revalidatePath } from "next/cache";
import { REVIEW_ERRORS, parseTxReview } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";

export type ReviewState = { error: string | null; doneId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function reviewTx(_prev: ReviewState, fd: FormData): Promise<ReviewState> {
  const parsed = parseTxReview((k) => fd.get(k));
  if (!parsed.ok) return { error: REVIEW_ERRORS[parsed.error], doneId: null };
  const v = parsed.value;
  const supabase = await createClient();

  let category = v.categoryId;
  if (v.action === "income") {
    // 수입은 급여만 (PRD 7장)
    const { data: salary } = await supabase
      .from("categories")
      .select("id")
      .eq("kind", "income")
      .eq("name", "급여")
      .not("parent_id", "is", null)
      .maybeSingle<{ id: string }>();
    if (!salary) return { error: "급여 분류를 찾지 못했어요.", doneId: null };
    category = salary.id;
  }

  const { error } = await supabase.rpc("review_transaction", {
    p_id: v.id,
    p_action: v.action,
    p_category: category,
    p_detail: v.detail,
    p_memo: v.memo,
    p_reason: v.reason,
    p_prev_month: v.prevMonth,
    p_remember: v.remember,
  });
  if (error) {
    console.error("정리 저장 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "23514"
          ? "고른 분류를 쓸 수 없어요. 숨긴 분류인지 확인해 주세요."
          : error.code === "22023"
            ? "이미 정리된 항목이에요. 새로고침해 주세요."
            : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
      doneId: null,
    };
  }
  revalidatePath("/review");
  revalidatePath("/");
  return { error: null, doneId: v.id };
}

/** 해석 실패 알림을 무시 */
export async function ignoreNotification(_prev: ReviewState, fd: FormData): Promise<ReviewState> {
  const id = fd.get("id");
  if (typeof id !== "string" || !UUID.test(id)) return { error: REVIEW_ERRORS.item, doneId: null };
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_notification", { p_raw: id, p_action: "ignore" });
  if (error) {
    console.error("알림 무시 실패", error.code ?? "unknown");
    return { error: "처리하지 못했어요. 새로고침해 주세요.", doneId: null };
  }
  revalidatePath("/review");
  revalidatePath("/");
  return { error: null, doneId: id };
}
