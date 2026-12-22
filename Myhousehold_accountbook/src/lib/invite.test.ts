import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail } from "./invite.ts";

test("초대 이메일: 공백 제거·소문자, 형식 아니면 거부", () => {
  assert.equal(normalizeEmail("  Wife.Test@Gmail.com "), "wife.test@gmail.com");
  assert.equal(normalizeEmail("a@b.co"), "a@b.co");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail("a b@gmail.com"), null);
  assert.equal(normalizeEmail("a@gmail"), null);
  assert.equal(normalizeEmail(""), null);
  assert.equal(normalizeEmail(null), null);
  assert.equal(normalizeEmail(`${"a".repeat(250)}@b.co`), null);
});
