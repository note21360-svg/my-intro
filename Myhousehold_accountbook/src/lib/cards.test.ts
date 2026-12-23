import { test } from "node:test";
import assert from "node:assert/strict";
import { isAutoCollected, normalizeCardName, paymentChoices } from "./cards.ts";

test("카드 이름: 공백 정리, 1~20자, 현금·기타결제·온누리상품권은 안 됨", () => {
  assert.equal(normalizeCardName("  국민카드 "), "국민카드");
  assert.equal(normalizeCardName("신한   카드"), "신한 카드");
  assert.equal(normalizeCardName(""), null);
  assert.equal(normalizeCardName("   "), null);
  assert.equal(normalizeCardName("가".repeat(20)), "가".repeat(20));
  assert.equal(normalizeCardName("가".repeat(21)), null);
  assert.equal(normalizeCardName("현금"), null);
  assert.equal(normalizeCardName("기타결제"), null);
  assert.equal(normalizeCardName("온누리상품권"), null);
  assert.equal(normalizeCardName(null), null);
});

test("자동 수집 표시: 해석기 있는 카드사 + 사용 중인 기기가 있을 때만", () => {
  assert.equal(isAutoCollected("현대카드", true), true);
  assert.equal(isAutoCollected("현대카드", false), false);
  assert.equal(isAutoCollected("하나카드", true), false);
  assert.equal(isAutoCollected("국민카드", true), false);
});

test("결제수단 칩: 현금·기타결제 다음에 내 카드, 겹치면 한 번만", () => {
  assert.deepEqual(paymentChoices(["현대카드", "우리카드"]), ["현금", "기타결제", "현대카드", "우리카드"]);
  // 고치는 거래가 지금 내 목록에 없는 카드를 쓰고 있으면 그것도 보여준다
  assert.deepEqual(paymentChoices(["우리카드"], "하나카드"), ["현금", "기타결제", "우리카드", "하나카드"]);
  assert.deepEqual(paymentChoices(["우리카드"], "우리카드", null), ["현금", "기타결제", "우리카드"]);
  assert.deepEqual(paymentChoices([]), ["현금", "기타결제"]);
});
