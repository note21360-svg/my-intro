// 저녁 정리 화면(PRD 8.3)의 동작과 값 검사. 화면과 서버가 같은 규칙을 쓴다.

import { DETAIL_MAX, MEMO_MAX } from "./entry.ts";

/** 지출 제외 사유 (PRD 9장). '수입 아님'은 입금에만 쓴다. */
export const EXCLUDE_REASONS = [
  { value: "card_bill", label: "카드대금" },
  { value: "own_transfer", label: "내 계좌 간 이체" },
  { value: "household_transfer", label: "우리집 내 이체" },
  { value: "cash_withdrawal", label: "현금 인출" },
  { value: "voucher_purchase", label: "상품권 구매" },
  { value: "other", label: "기타" },
] as const;
export type ExcludeReason = (typeof EXCLUDE_REASONS)[number]["value"];

/** 입금에만 쓰는 사유 (PRD 8.4) */
const DEPOSIT_REASON_LABEL: Record<string, string> = {
  not_income: "수입 아님",
  refund: "환불",
  settlement: "정산",
  interest: "이자",
};

export function excludeReasonLabel(reason: string | null): string {
  if (reason && DEPOSIT_REASON_LABEL[reason]) return DEPOSIT_REASON_LABEL[reason];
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

// ── 입금 정리 (PRD 8.4): 급여 / 환불 / 정산 / 이자 / 기타(무시·수입 기록) ──

export const DEPOSIT_ACTIONS = ["salary", "refund", "settlement", "interest", "other_ignore", "other_income"] as const;
export type DepositAction = (typeof DEPOSIT_ACTIONS)[number];

export type DepositReview = {
  id: string;
  action: DepositAction;
  linkId: string | null; // 환불·정산이 줄일 지출
  prevMonth: boolean; // 급여만
  detail: string | null;
  memo: string | null;
};

export type DepositError = "item" | "link" | "detail" | "memo";
export const DEPOSIT_ERRORS: Record<DepositError, string> = {
  item: REVIEW_ERRORS.item,
  link: "줄일 지출을 골라 주세요.",
  detail: REVIEW_ERRORS.detail,
  memo: REVIEW_ERRORS.memo,
};

export function parseDepositReview(
  get: (k: string) => unknown,
): { ok: true; value: DepositReview } | { ok: false; error: DepositError } {
  const id = get("id");
  const action = get("action");
  if (typeof id !== "string" || !UUID.test(id) || !DEPOSIT_ACTIONS.includes(action as DepositAction)) {
    return { ok: false, error: "item" };
  }
  const a = action as DepositAction;
  let linkId: string | null = null;
  if (a === "refund" || a === "settlement") {
    const l = get("link_id");
    if (typeof l !== "string" || !UUID.test(l)) return { ok: false, error: "link" };
    linkId = l;
  }
  const detail = text(get("detail"), DETAIL_MAX);
  if (detail === false) return { ok: false, error: "detail" };
  const memo = text(get("memo"), MEMO_MAX);
  if (memo === false) return { ok: false, error: "memo" };
  return {
    ok: true,
    value: { id, action: a, linkId, prevMonth: a === "salary" && get("prev_month") === "on", detail, memo },
  };
}

/** 환불·정산으로 고를 수 있는 지출: 입금일 이전 90일 안, 남은 금액이 입금액 이상 */
export const LINK_LOOKBACK_DAYS = 90;
export function canLink(
  e: { date: string; amount: number; refunded: number },
  deposit: { date: string; amount: number },
  fromDate: string,
): boolean {
  return e.date <= deposit.date && e.date >= fromDate && e.amount - e.refunded >= deposit.amount;
}

// ── 거래 분류 탭: 이미 정리한 자동 거래를 다시 분류 ──

const DEPOSIT_REASONS = ["not_income", "refund", "settlement", "interest"];

/** 다시 분류할 때 열 패널의 상태 (DB reopen_transaction 과 같은 규칙) */
export function reopenTarget(t: {
  kind: string;
  status: string;
  excludeReason: string | null;
  paymentMethod: string | null;
}): "unclassified" | "needs_review" | "income_pending" | null {
  if (t.status === "cancelled") return null;
  if (t.status === "unclassified" || t.status === "needs_review" || t.status === "income_pending") return t.status;
  const deposit = t.kind === "income" || (t.kind === "excluded" && DEPOSIT_REASONS.includes(t.excludeReason ?? ""));
  if (deposit) return "income_pending";
  return (t.paymentMethod ?? "").endsWith("계좌") ? "needs_review" : "unclassified";
}
