"use server";

// 저녁 정리 저장. 금액·이름은 서버 로그에 남기지 않는다 (오류 코드만).

import { revalidatePath } from "next/cache";
import { DEPOSIT_ERRORS, REVIEW_ERRORS, parseDepositReview, parseTxReview } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";

export type ReviewState = { error: string | null; doneId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 거래 분류 탭: 이미 정리한 거래면 먼저 정리 전 상태로 되돌린다 */
async function reopenIfAsked(supabase: Awaited<ReturnType<typeof createClient>>, fd: FormData, id: string): Promise<string | null> {
  if (fd.get("reopen") !== "1") return null;
  const { error } = await supabase.rpc("reopen_transaction", { p_id: id });
  if (!error) return null;
  console.error("다시 분류 실패", error.code ?? "unknown");
  return "이 거래는 다시 분류할 수 없어요. 새로고침해 주세요.";
}

function revalidateAll() {
  revalidatePath("/review");
  revalidatePath("/");
  revalidatePath("/categories/tx");
}

export async function reviewTx(_prev: ReviewState, fd: FormData): Promise<ReviewState> {
  const parsed = parseTxReview((k) => fd.get(k));
  if (!parsed.ok) return { error: REVIEW_ERRORS[parsed.error], doneId: null };
  const v = parsed.value;
  const supabase = await createClient();
  const reopenError = await reopenIfAsked(supabase, fd, v.id);
  if (reopenError) return { error: reopenError, doneId: null };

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
          ? "고른 분류를 쓸 수 없어요. 숨긴 분류이거나, 환불·정산이 연결된 지출은 지출 제외로 바꿀 수 없어요."
          : error.code === "22023"
            ? "이미 정리된 항목이에요. 새로고침해 주세요."
            : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
      doneId: null,
    };
  }
  // '항상 이렇게'를 끄고 저장 → 이 이름으로 만든 규칙을 지운다
  const forget = fd.get("forget_rule");
  if (!v.remember && v.action !== "ignore" && typeof forget === "string" && UUID.test(forget)) {
    const del = await supabase.from("classify_rules").delete().eq("id", forget);
    if (del.error) console.error("규칙 지우기 실패", del.error.code ?? "unknown");
  }
  revalidateAll();
  revalidatePath("/settings/rules");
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

/** 입금 정리: 급여 / 환불 / 정산 / 이자 / 기타(무시·수입 기록) (PRD 8.4) */
export async function reviewDeposit(_prev: ReviewState, fd: FormData): Promise<ReviewState> {
  const parsed = parseDepositReview((k) => fd.get(k));
  if (!parsed.ok) return { error: DEPOSIT_ERRORS[parsed.error], doneId: null };
  const v = parsed.value;
  const supabase = await createClient();
  const reopenError = await reopenIfAsked(supabase, fd, v.id);
  if (reopenError) return { error: reopenError, doneId: null };
  const { error } = await supabase.rpc("review_deposit", {
    p_id: v.id,
    p_action: v.action,
    p_link: v.linkId,
    p_prev_month: v.prevMonth,
    p_detail: v.detail,
    p_memo: v.memo,
  });
  if (error) {
    console.error("입금 정리 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "22003"
          ? "고른 지출의 남은 금액보다 입금이 커요. 다른 지출을 골라 주세요."
          : error.code === "22023"
            ? "이미 정리됐거나 고를 수 없는 지출이에요. 새로고침해 주세요."
            : error.code === "23514"
              ? "분류를 찾지 못했어요. 분류 설정을 확인해 주세요."
              : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
      doneId: null,
    };
  }
  revalidateAll();
  return { error: null, doneId: v.id };
}
