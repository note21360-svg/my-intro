// 가계 주인 이메일 판별 테스트. 실제 이메일 대신 가짜 값만 쓴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnerEmail } from "./env.ts";

test("가계 주인 이메일: 대소문자·앞뒤 공백 무시", () => {
  assert.equal(isOwnerEmail("Owner@Example.com", " owner@example.com "), true);
});

test("가계 주인 이메일: 다른 계정·빈 값은 거부", () => {
  assert.equal(isOwnerEmail("someone@example.com", "owner@example.com"), false);
  assert.equal(isOwnerEmail(null, "owner@example.com"), false);
  assert.equal(isOwnerEmail("owner@example.com", ""), false);
  assert.equal(isOwnerEmail("owner@example.com", undefined), false);
});
