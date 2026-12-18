import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeNickname } from "./nickname.ts";

test("닉네임: 앞뒤 공백을 지우고 가운데 공백은 하나로", () => {
  assert.equal(normalizeNickname("  알뜰   살림꾼 "), "알뜰 살림꾼");
});

test("닉네임: 빈 값과 공백만 있는 값은 거부", () => {
  assert.equal(normalizeNickname(""), null);
  assert.equal(normalizeNickname("   "), null);
  assert.equal(normalizeNickname(null), null);
});

test("닉네임: 20자까지 허용, 21자는 거부", () => {
  assert.equal(normalizeNickname("가".repeat(20)), "가".repeat(20));
  assert.equal(normalizeNickname("가".repeat(21)), null);
});

test("분류 이름: 같은 규칙, 최대 글자 수는 인자로", async () => {
  const { normalizeName } = await import("./nickname.ts");
  assert.equal(normalizeName(" 야식 ", 20), "야식");
  assert.equal(normalizeName("가".repeat(21), 20), null);
});
