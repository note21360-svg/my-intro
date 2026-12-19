// 수동 입력(PRD 8.2) 값 검사. 화면과 서버가 같은 규칙을 쓴다.

import { parseYmd, type YMD } from "./kst.ts";

export const MANUAL_PAYMENT_METHODS = ["현금", "기타결제"] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
export const MAX_AMOUNT = 10_000_000_000;
export const DETAIL_MAX = 100;
export const MEMO_MAX = 200;

/** "12,000" 같은 입력을 원 단위 정수로. 숫자와 쉼표만 허용. 틀리면 null. */
export function parseWonInput(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[,\s]/g, "");
  if (!/^\d{1,11}$/.test(digits)) return null;
  const n = Number(digits);
  return n > 0 && n <= MAX_AMOUNT ? n : null;
}

/** 월 저축액 입력: 0원도 허용한다. 틀리면 null. */
export function parseSavingInput(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[,\s]/g, "");
  if (!/^\d{1,11}$/.test(digits)) return null;
  const n = Number(digits);
  return n <= MAX_AMOUNT ? n : null;
}

/** 입력 중 금액 칸 표시용: 숫자만 남기고 쉼표를 넣는다. */
export function formatWonInput(input: string): string {
  const digits = input.replace(/\D/g, "").replace(/^0+/, "").slice(0, 11);
  return digits ? Number(digits).toLocaleString("ko-KR") : "";
}

export function isValidYmd(input: unknown): input is YMD {
  if (typeof input !== "string") return false;
  try {
    parseYmd(input);
    return true;
  } catch {
    return false;
  }
}

function optionalText(input: unknown, max: number): string | null | false {
  if (input == null) return null;
  if (typeof input !== "string") return false;
  const v = input.trim();
  if (!v) return null;
  return [...v].length <= max ? v : false;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type EntryInput = {
  kind: "expense" | "income";
  amount: number;
  date: YMD;
  paymentMethod: string | null; // 지출만 (보통 현금·기타결제, 알림에서 등록할 때는 카드사도)
  categoryId: string | null; // 지출: 고른 소분류. 수입: 서버가 '급여'로 채운다
  countAsPrevMonth: boolean; // 수입만
  detail: string | null;
  memo: string | null;
};

export type EntryError = "kind" | "amount" | "date" | "payment" | "category" | "detail" | "memo";

export const ENTRY_ERRORS: Record<EntryError, string> = {
  kind: "지출인지 급여인지 골라 주세요.",
  amount: "금액을 1원 이상 숫자로 입력해 주세요.",
  date: "날짜를 확인해 주세요.",
  payment: "결제수단을 골라 주세요.",
  category: "소분류까지 골라 주세요.",
  detail: `세부사항은 ${DETAIL_MAX}자까지 쓸 수 있어요.`,
  memo: `비고는 ${MEMO_MAX}자까지 쓸 수 있어요.`,
};

/** 폼 값을 검사해 저장할 값으로 바꾼다. */
export function parseEntry(
  get: (key: string) => unknown,
  extraPayments: readonly string[] = [],
): { ok: true; value: EntryInput } | { ok: false; error: EntryError } {
  const kind = get("kind");
  if (kind !== "expense" && kind !== "income") return { ok: false, error: "kind" };

  const amount = parseWonInput(get("amount"));
  if (amount === null) return { ok: false, error: "amount" };

  const date = get("date");
  if (!isValidYmd(date)) return { ok: false, error: "date" };

  let paymentMethod: string | null = null;
  let categoryId: string | null = null;
  if (kind === "expense") {
    const pm = get("payment_method");
    const allowed: readonly string[] = [...MANUAL_PAYMENT_METHODS, ...extraPayments];
    if (typeof pm !== "string" || !allowed.includes(pm)) return { ok: false, error: "payment" };
    paymentMethod = pm;
    const cid = get("category_id");
    if (typeof cid !== "string" || !UUID.test(cid)) return { ok: false, error: "category" };
    categoryId = cid;
  }

  const detail = optionalText(get("detail"), DETAIL_MAX);
  if (detail === false) return { ok: false, error: "detail" };
  const memo = optionalText(get("memo"), MEMO_MAX);
  if (memo === false) return { ok: false, error: "memo" };

  return {
    ok: true,
    value: {
      kind,
      amount,
      date,
      paymentMethod,
      categoryId,
      countAsPrevMonth: kind === "income" && get("count_as_prev_month") === "on",
      detail,
      memo,
    },
  };
}
