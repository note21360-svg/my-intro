import { test } from "node:test";
import assert from "node:assert/strict";
import { formatWonInput, parseEntry, parseSavingInput, parseWonInput } from "./entry.ts";

const CAT = "11111111-2222-3333-4444-555555555555";
const form = (o: Record<string, string>) => (k: string) => o[k] ?? null;

test("금액 입력: 쉼표 허용, 0·음수·소수·글자는 거부", () => {
  assert.equal(parseWonInput("12,000"), 12000);
  assert.equal(parseWonInput(" 4500000 "), 4_500_000);
  assert.equal(parseWonInput("0"), null);
  assert.equal(parseWonInput("-100"), null);
  assert.equal(parseWonInput("12.5"), null);
  assert.equal(parseWonInput("만원"), null);
});

test("금액 칸 표시: 입력하는 대로 쉼표", () => {
  assert.equal(formatWonInput("1234567"), "1,234,567");
  assert.equal(formatWonInput("00a12"), "12");
  assert.equal(formatWonInput(""), "");
});

test("지출: 결제수단과 소분류가 있어야 한다", () => {
  const ok = parseEntry(form({ kind: "expense", amount: "12,000", date: "2026-12-31", payment_method: "현금", category_id: CAT }));
  assert.deepEqual(ok, {
    ok: true,
    value: { kind: "expense", amount: 12000, date: "2026-12-31", paymentMethod: "현금", categoryId: CAT, countAsPrevMonth: false, detail: null, memo: null },
  });
  assert.deepEqual(parseEntry(form({ kind: "expense", amount: "1", date: "2026-12-31", payment_method: "현대카드", category_id: CAT })), { ok: false, error: "payment" });
  assert.deepEqual(parseEntry(form({ kind: "expense", amount: "1", date: "2026-12-31", payment_method: "현금" })), { ok: false, error: "category" });
});

test("급여: 전달 스위치는 급여에만 붙는다", () => {
  const r = parseEntry(form({ kind: "income", amount: "4,500,000", date: "2027-01-03", count_as_prev_month: "on" }));
  assert.equal(r.ok && r.value.countAsPrevMonth, true);
  const e = parseEntry(form({ kind: "expense", amount: "1", date: "2027-01-03", payment_method: "현금", category_id: CAT, count_as_prev_month: "on" }));
  assert.equal(e.ok && e.value.countAsPrevMonth, false);
});

test("날짜: 없는 날짜는 거부 (윤년 포함)", () => {
  const base = { kind: "income", amount: "1" };
  assert.deepEqual(parseEntry(form({ ...base, date: "2027-02-29" })), { ok: false, error: "date" });
  assert.equal(parseEntry(form({ ...base, date: "2028-02-29" })).ok, true);
});

test("월 저축액 입력: 0원 허용, 쉼표 허용, 음수·글자 거부", () => {
  assert.equal(parseSavingInput("1,500,000"), 1_500_000);
  assert.equal(parseSavingInput("0"), 0);
  assert.equal(parseSavingInput("-1"), null);
  assert.equal(parseSavingInput("백만"), null);
});

test("알림에서 등록할 때만 카드사 결제수단을 허용한다", () => {
  const f = form({ kind: "expense", amount: "1,000", date: "2026-12-19", payment_method: "현대카드", category_id: CAT });
  assert.deepEqual(parseEntry(f), { ok: false, error: "payment" });
  const r = parseEntry(f, ["현대카드", "삼성카드"]);
  assert.equal(r.ok && r.value.paymentMethod, "현대카드");
});
