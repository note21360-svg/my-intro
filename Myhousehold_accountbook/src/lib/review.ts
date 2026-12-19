// 저녁 정리 화면(PRD 8.3)의 동작과 값 검사. 화면과 서버가 같은 규칙을 쓴다.

import { DETAIL_MAX, MEMO_MAX } from "./entry.ts";

/** 지출 제외 사유 (PRD 9장). '수입 아님'은 입금에만 쓴다. */
export const EXCLUDE_REASONS = [
  { value: "card_bill", label: "카드대금" },
  { value: "own_transfer", label: "내 계좌 간 이체" },
  { value: "cash_withdrawal", label: "현금 인출" },
  { value: "voucher_purchase", label: "상품권 구매" },
  { value: "other", label: "기타" },
] as const;
export type ExcludeReason = (typeof EXCLUDE_REASONS)[number]["value"];

export function excludeReasonLabel(reason: string | null): string {
  if (reason === "not_income") return "수입 아님";
  return EXCLUDE_REASONS.find((r) => r.value === reason)?.label ?? "기타";
}

export type TxAction = "classify" | "exclude" | "income" | "not_income" | "ignore";

export type TxReview = {
  id: string;
  action: TxAction;
  categoryId: string | null;
  reason: ExcludeReason | null;
  prevMonth: boolean;
  remember: boolean; // '앞으로 이 이름은 항상 이렇게' → 규칙 저장 (무시는 제외)
  detail: string | null;
  memo: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTIONS: readonly TxAction[] = ["classify", "exclude", "income", "not_income", "ignore"];

function text(v: unknown, max: number): string | null | false {
  if (v == null) return null;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (!t) return null;
  return [...t].length <= max ? t : false;
}

export type ReviewError = "item" | "category" | "reason" | "detail" | "memo";
export const REVIEW_ERRORS: Record<ReviewError, string> = {
  item: "정리할 항목을 찾지 못했어요. 새로고침해 주세요.",
  category: "소분류까지 골라 주세요.",
  reason: "제외 이유를 골라 주세요.",
  detail: `세부사항은 ${DETAIL_MAX}자까지 쓸 수 있어요.`,
  memo: `비고는 ${MEMO_MAX}자까지 쓸 수 있어요.`,
};

/** 거래 정리 폼 값 검사 */
export function parseTxReview(get: (k: string) => unknown): { ok: true; value: TxReview } | { ok: false; error: ReviewError } {
  const id = get("id");
  const action = get("action");
  if (typeof id !== "string" || !UUID.test(id) || !ACTIONS.includes(action as TxAction)) return { ok: false, error: "item" };
  const a = action as TxAction;

  let categoryId: string | null = null;
  if (a === "classify") {
    const c = get("category_id");
    if (typeof c !== "string" || !UUID.test(c)) return { ok: false, error: "category" };
    categoryId = c;
  }
  let reason: ExcludeReason | null = null;
  if (a === "exclude") {
    const r = get("reason");
    if (!EXCLUDE_REASONS.some((x) => x.value === r)) return { ok: false, error: "reason" };
    reason = r as ExcludeReason;
  }
  const detail = text(get("detail"), DETAIL_MAX);
  if (detail === false) return { ok: false, error: "detail" };
  const memo = text(get("memo"), MEMO_MAX);
  if (memo === false) return { ok: false, error: "memo" };

  return {
    ok: true,
    value: {
      id,
      action: a,
      categoryId,
      reason,
      prevMonth: a === "income" && get("prev_month") === "on",
      remember: a !== "ignore" && get("remember") === "on",
      detail,
      memo,
    },
  };
}
