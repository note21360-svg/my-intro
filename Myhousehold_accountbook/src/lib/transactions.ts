// DB 거래 행을 계산용 값으로 바꾸는 규칙. 대시보드와 달력이 같은 규칙을 쓴다.

import type { IncomeForBudget } from "./budget.ts";
import type { YMD } from "./kst.ts";
import { excludeReasonLabel } from "./review.ts";

/** 화면들이 읽어 오는 칸 (Supabase select 문자열과 짝) */
export const TX_SELECT =
  "id, kind, exclude_reason, status, amount, refunded_amount, tx_date, tx_time, member_id, count_as_prev_month, payment_method, counterparty, detail, memo, source, " +
  "category:category_id(name, kind, parent:parent_id(name, sort_order, color_index)), member:member_id(display_name, color_index)";

export type TxRow = {
  id: string;
  kind: "expense" | "income" | "excluded";
  exclude_reason: string | null;
  status: "unclassified" | "done" | "income_pending" | "needs_review" | "cancelled";
  amount: number;
  refunded_amount: number; // 환불·정산으로 줄어든 금액 (지출만)
  tx_date: YMD;
  tx_time: string | null; // "HH:MM:SS", 자동 수집만
  member_id: string;
  count_as_prev_month: boolean;
  payment_method: string | null;
  counterparty: string | null; // 가맹점 또는 상대방 (자동 수집)
  detail: string | null;
  memo: string | null;
  source: "auto" | "manual";
  category: {
    name: string;
    kind: "expense" | "income";
    parent: { name: string; sort_order: number; color_index: number | null } | null;
  } | null;
  member?: { display_name: string | null; color_index: number | null } | null; // 누가 썼는지
};

/** 거래 한 줄의 큰 글씨: 분류 이름, 없으면 상태 */
export function txLabel(t: { kind: string; status: string; categoryName: string | null; excludeReason?: string | null }): string {
  if (t.kind === "excluded") {
    const r = t.excludeReason ?? null;
    if (r === "not_income") return "수입 아님";
    if (r === "refund" || r === "settlement") return `${excludeReasonLabel(r)} · 지출에서 뺌`;
    if (r === "interest") return "이자 · 무시";
    return `지출 제외 · ${excludeReasonLabel(r)}`;
  }
  if (t.status === "needs_review") return "확인 필요";
  if (t.status === "income_pending") return "수입 확인 대기";
  if (t.kind === "income" && t.categoryName === "기타") return "기타 수입";
  return t.categoryName ?? "미분류";
}

/** 지출 합계에 넣는 금액: 원래 금액에서 연결된 환불·정산을 뺀 값 (원래 지출 날짜에서 줄인다) */
export function spentAmount(t: Pick<TxRow, "amount" | "refunded_amount">): number {
  return t.amount - (t.refunded_amount ?? 0);
}

/** 지출 합계에 넣는 거래: 지출이면서 취소·확인 필요가 아닌 것 (제외 거래는 kind가 excluded) */
export function countsAsExpense(t: Pick<TxRow, "kind" | "status">): boolean {
  return t.kind === "expense" && (t.status === "done" || t.status === "unclassified");
}

/** 예산 계산용 수입: 확정된 급여만 (PRD 7장, 8.4) */
export function toIncomes(rows: TxRow[], countedMemberIds: Set<string>): IncomeForBudget[] {
  return rows
    .filter((t) => t.kind === "income" && t.status === "done")
    .map((t) => ({
      amount: t.amount,
      depositDate: t.tx_date,
      countAsPrevMonth: t.count_as_prev_month,
      countedMember: countedMemberIds.has(t.member_id),
      isSalary: t.category?.kind === "income" && t.category.name === "급여",
    }));
}

export type ExpenseItem = { amount: number; date: YMD; group: string | null; groupOrder: number; groupColor: number | null };

export function toExpenses(rows: TxRow[]): ExpenseItem[] {
  return rows.filter(countsAsExpense).map((t) => ({
    amount: spentAmount(t),
    date: t.tx_date,
    group: t.category?.parent?.name ?? null,
    groupOrder: t.category?.parent?.sort_order ?? 1e9,
    groupColor: t.category?.parent?.color_index ?? null,
  }));
}
