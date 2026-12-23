import { test } from "node:test";
import assert from "node:assert/strict";
import { memberColor, memberShort } from "./memberColors.ts";

test("구성원 색: 순서대로 파랑·분홍, 없으면 회색", () => {
  assert.equal(memberColor(0), "#257de0");
  assert.equal(memberColor(1), "#ec4899");
  assert.equal(memberColor(null), "#6b7280");
  assert.equal(memberColor(9), "#6b7280");
});

test("동그라미 글자: 닉네임 앞 3글자까지", () => {
  assert.equal(memberShort("남편"), "남편");
  assert.equal(memberShort("하늘이"), "하늘이");
  assert.equal(memberShort("우리아내"), "우리아");
  assert.equal(memberShort("  ㅈ "), "ㅈ");
  assert.equal(memberShort(""), "?");
  assert.equal(memberShort(null), "?");
});
