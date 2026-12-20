import assert from "node:assert/strict";
import test from "node:test";
import { actionsFor, parseRule, ruleActionLabel } from "./rules.ts";

const CAT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const form = (m: Record<string, string>) => (k: string) => m[k] ?? null;

test("가맹점 규칙: 분류 지정, 글자 앞뒤 공백 정리", () => {
  const r = parseRule(form({ kind: "merchant", pattern: "  가나다  식당 ", action: "category", category_id: CAT }));
  assert.equal(r.ok && r.value.pattern, "가나다 식당");
  assert.equal(r.ok && r.value.id, null);
});

test("받는 곳 규칙: 지출 제외(카드대금)", () => {
  const r = parseRule(form({ kind: "receiver", pattern: "삼성카드", action: "exclude", reason: "card_bill" }));
  assert.equal(r.ok && r.value.reason, "card_bill");
});

test("보낸 사람 규칙은 수입/수입 아님만", () => {
  assert.deepEqual(parseRule(form({ kind: "sender", pattern: "회사", action: "category", category_id: CAT })), { ok: false, error: "action" });
  assert.ok(parseRule(form({ kind: "sender", pattern: "회사", action: "income" })).ok);
  assert.deepEqual(actionsFor("merchant"), ["category", "exclude"]);
});

test("빈 글자, 너무 긴 글자, 모르는 종류는 거부", () => {
  assert.deepEqual(parseRule(form({ kind: "merchant", pattern: "  ", action: "exclude", reason: "other" })), { ok: false, error: "pattern" });
  assert.deepEqual(parseRule(form({ kind: "merchant", pattern: "가".repeat(51), action: "exclude", reason: "other" })), { ok: false, error: "pattern" });
  assert.deepEqual(parseRule(form({ kind: "account", pattern: "x", action: "income" })), { ok: false, error: "kind" });
});

test("처리 설명", () => {
  assert.equal(ruleActionLabel({ action: "exclude", exclude_reason: "card_bill", categoryLabel: null }), "지출 제외 · 카드대금");
  assert.equal(ruleActionLabel({ action: "category", exclude_reason: null, categoryLabel: "고정비 › 통신비" }), "고정비 › 통신비");
});

import { matchRule, type RuleLite } from "./rules.ts";

test("이름에 걸리는 규칙 찾기", () => {
  const rules: RuleLite[] = [
    { id: "a", kind: "receiver", pattern: "삼성카드", created_at: "2026-12-01" },
    { id: "b", kind: "merchant", pattern: "가나다", created_at: "2026-12-01" },
    { id: "c", kind: "merchant", pattern: "가나다식당", created_at: "2026-12-02" },
    { id: "d", kind: "sender", pattern: "약국", created_at: "2026-12-01" },
  ];
  assert.deepEqual(matchRule(rules, "merchant", "가나다식당"), { id: "c", pattern: "가나다식당", exact: true });
  assert.deepEqual(matchRule(rules, "merchant", "가나다마트"), { id: "b", pattern: "가나다", exact: false });
  assert.deepEqual(matchRule(rules, "receiver", "삼성카드(주)"), { id: "a", pattern: "삼성카드", exact: false });
  assert.equal(matchRule(rules, "merchant", "삼성카드"), null); // 종류가 다르면 안 걸림
  assert.equal(matchRule(rules, "merchant", null), null);
  assert.deepEqual(matchRule(rules, "merchant", " 가나다식당 "), { id: "c", pattern: "가나다식당", exact: true });
});
