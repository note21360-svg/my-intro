import assert from "node:assert/strict";
import test from "node:test";
import { generateDeviceToken, hashDeviceToken, looksLikeDeviceToken } from "./deviceToken.ts";

test("기기 토큰: 43자, 매번 다르고, 모양 검사를 통과한다", () => {
  const a = generateDeviceToken();
  const b = generateDeviceToken();
  assert.equal(a.length, 43);
  assert.notEqual(a, b);
  assert.ok(looksLikeDeviceToken(a));
});

test("기기 토큰 해시: SHA-256 16진수 64자, 같은 토큰은 같은 해시, 원래 값을 담지 않는다", () => {
  const t = generateDeviceToken();
  const h = hashDeviceToken(t);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, hashDeviceToken(t));
  assert.ok(!h.includes(t));
  // 알려진 값 (가짜 토큰)
  assert.equal(
    hashDeviceToken("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("기기 토큰 모양 검사: 길이·글자가 틀리면 거른다", () => {
  assert.equal(looksLikeDeviceToken(""), false);
  assert.equal(looksLikeDeviceToken("a".repeat(42)), false);
  assert.equal(looksLikeDeviceToken("a".repeat(44)), false);
  assert.equal(looksLikeDeviceToken("a".repeat(42) + "="), false);
  assert.equal(looksLikeDeviceToken(null), false);
});
