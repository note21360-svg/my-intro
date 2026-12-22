import assert from "node:assert/strict";
import test from "node:test";
import { EXCLUDE_REASONS, excludeReasonLabel, parseTxReview } from "./review.ts";

const ID = "11111111-2222-4333-8444-555555555555";
const CAT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const form = (m: Record<string, string>) => (k: string) => m[k] ?? null;

test("분류 지정: 소분류가 있어야 한다", () => {
  assert.deepEqual(parseTxReview(form({ id: ID, action: "classify" })), { ok: false, error: "category" });
  const r = parseTxReview(form({ id: ID, action: "classify", category_id: CAT, detail: " 점심 " }));
  assert.equal(r.ok && r.value.categoryId, CAT);
  assert.equal(r.ok && r.value.detail, "점심");
});

test("지출 제외: 정해진 사유만", () => {
  assert.deepEqual(parseTxReview(form({ id: ID, action: "exclude", reason: "not_income" })), { ok: false, error: "reason" });
  const r = parseTxReview(form({ id: ID, action: "exclude", reason: "card_bill" }));
  assert.equal(r.ok && r.value.reason, "card_bill");
});

test("수입: 전달 수입 스위치는 수입 동작에서만", () => {
  const r = parseTxReview(form({ id: ID, action: "income", prev_month: "on" }));
  assert.equal(r.ok && r.value.prevMonth, true);
  const n = parseTxReview(form({ id: ID, action: "not_income", prev_month: "on" }));
  assert.equal(n.ok && n.value.prevMonth, false);
});

test("잘못된 항목·동작·긴 글자는 거부", () => {
  assert.deepEqual(parseTxReview(form({ id: "x", action: "classify" })), { ok: false, error: "item" });
  assert.deepEqual(parseTxReview(form({ id: ID, action: "delete" })), { ok: false, error: "item" });
  assert.deepEqual(parseTxReview(form({ id: ID, action: "ignore", memo: "가".repeat(201) })), { ok: false, error: "memo" });
});

test("제외 사유 이름", () => {
  assert.equal(excludeReasonLabel("card_bill"), "카드대금");
  assert.equal(excludeReasonLabel("not_income"), "수입 아님");
});

test("'항상 이렇게'는 무시에는 적용하지 않는다", () => {
  const r = parseTxReview(form({ id: ID, action: "exclude", reason: "card_bill", remember: "on" }));
  assert.equal(r.ok && r.value.remember, true);
  const i = parseTxReview(form({ id: ID, action: "ignore", remember: "on" }));
  assert.equal(i.ok && i.value.remember, false);
});

// ── 입금 정리 (PRD 8.4) ──
import { canLink, parseDepositReview } from "./review.ts";
import { spentAmount, txLabel } from "./transactions.ts";

const LINK = "22222222-2222-4222-8222-222222222222";

test("입금 정리 값 검사: 환불·정산은 지출을 골라야 한다", () => {
  assert.deepEqual(parseDepositReview(form({ id: ID, action: "refund" })), { ok: false, error: "link" });
  const r = parseDepositReview(form({ id: ID, action: "settlement", link_id: LINK, prev_month: "on" }));
  assert.equal(r.ok && r.value.linkId, LINK);
  assert.equal(r.ok && r.value.prevMonth, false); // 전달 수입은 급여만
  const s = parseDepositReview(form({ id: ID, action: "salary", prev_month: "on", link_id: LINK }));
  assert.equal(s.ok && s.value.prevMonth, true);
  assert.equal(s.ok && s.value.linkId, null);
  assert.deepEqual(parseDepositReview(form({ id: ID, action: "income" })), { ok: false, error: "item" });
  for (const a of ["interest", "other_ignore", "other_income"]) assert.equal(parseDepositReview(form({ id: ID, action: a })).ok, true);
});

test("환불·정산 연결 후보: 입금일 이전 90일, 남은 금액 ≥ 입금액", () => {
  const dep = { date: "2027-01-02", amount: 20000 };
  const from = "2026-10-04";
  assert.equal(canLink({ date: "2026-12-28", amount: 40000, refunded: 0 }, dep, from), true);
  assert.equal(canLink({ date: "2026-12-28", amount: 40000, refunded: 25000 }, dep, from), false);
  assert.equal(canLink({ date: "2027-01-03", amount: 40000, refunded: 0 }, dep, from), false); // 입금보다 뒤
  assert.equal(canLink({ date: "2026-10-03", amount: 40000, refunded: 0 }, dep, from), false); // 90일 넘음
  assert.equal(canLink({ date: "2027-01-02", amount: 20000, refunded: 0 }, dep, from), true); // 같은 날, 딱 맞음
});

test("환불·정산된 지출은 원래 날짜에서 줄어든 금액으로 센다", () => {
  assert.equal(spentAmount({ amount: 40000, refunded_amount: 20000 }), 20000);
  assert.equal(spentAmount({ amount: 40000, refunded_amount: 0 }), 40000);
});

test("입금 라벨", () => {
  assert.equal(txLabel({ kind: "excluded", status: "done", categoryName: null, excludeReason: "refund" }), "환불 · 지출에서 뺌");
  assert.equal(txLabel({ kind: "excluded", status: "done", categoryName: null, excludeReason: "settlement" }), "정산 · 지출에서 뺌");
  assert.equal(txLabel({ kind: "excluded", status: "done", categoryName: null, excludeReason: "interest" }), "이자 · 무시");
  assert.equal(txLabel({ kind: "excluded", status: "done", categoryName: null, excludeReason: "not_income" }), "수입 아님");
  assert.equal(txLabel({ kind: "income", status: "done", categoryName: "기타" }), "기타 수입");
  assert.equal(txLabel({ kind: "income", status: "done", categoryName: "급여" }), "급여");
});

import { reopenTarget } from "./review.ts";

test("다시 분류할 때 열 상태", () => {
  const base = { excludeReason: null, paymentMethod: "삼성카드" };
  assert.equal(reopenTarget({ ...base, kind: "expense", status: "done" }), "unclassified");
  assert.equal(reopenTarget({ kind: "excluded", status: "done", excludeReason: "card_bill", paymentMethod: "카카오뱅크 계좌" }), "needs_review");
  assert.equal(reopenTarget({ kind: "excluded", status: "done", excludeReason: "own_transfer", paymentMethod: "카카오뱅크 계좌" }), "needs_review");
  assert.equal(reopenTarget({ kind: "excluded", status: "done", excludeReason: "settlement", paymentMethod: "카카오뱅크 계좌" }), "income_pending");
  assert.equal(reopenTarget({ kind: "excluded", status: "done", excludeReason: "not_income", paymentMethod: "카카오뱅크 계좌" }), "income_pending");
  assert.equal(reopenTarget({ kind: "income", status: "done", excludeReason: null, paymentMethod: "카카오뱅크 계좌" }), "income_pending");
  assert.equal(reopenTarget({ kind: "excluded", status: "done", excludeReason: "voucher_purchase", paymentMethod: "삼성카드" }), "unclassified");
  assert.equal(reopenTarget({ ...base, kind: "expense", status: "unclassified" }), "unclassified");
  assert.equal(reopenTarget({ ...base, kind: "expense", status: "cancelled" }), null);
});

test("제외 사유: 아내 연결 후 쓰는 '우리집 내 이체'", () => {
  assert.equal(excludeReasonLabel("household_transfer"), "우리집 내 이체");
  assert.ok(EXCLUDE_REASONS.some((r) => r.value === "household_transfer"));
});
