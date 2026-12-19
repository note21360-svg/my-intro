import assert from "node:assert/strict";
import test from "node:test";
import { excludeReasonLabel, parseTxReview } from "./review.ts";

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
