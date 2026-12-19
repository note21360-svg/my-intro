import assert from "node:assert/strict";
import test from "node:test";
import { toApplyPayload } from "./ingestApply.ts";

test("카드 해석 결과에 결제수단 이름을 붙인다", () => {
  const p = toApplyPayload({
    kind: "card", issuer: "hyundai", action: "approve", amount: 1000, date: "2026-12-19", time: "16:38",
    merchant: "가나다약국", installmentMonths: null,
  });
  assert.equal(p.paymentMethod, "현대카드");
  assert.equal(p.merchant, "가나다약국");
});

test("온누리·은행도 결제수단을 붙인다", () => {
  assert.equal(toApplyPayload({ kind: "onnuri", issuer: "samsung", amount: 32000 }).paymentMethod, "삼성카드");
  const b = toApplyPayload({
    kind: "bank", bank: "kakaobank", direction: "in", amount: 1, date: "2026-12-19", time: "10:00",
    counterparty: "홍길동", accountAlias: "입출금통장", accountLast4: "1111",
  });
  assert.equal(b.paymentMethod, "카카오뱅크 계좌");
});

test("목록에 없는 카드사는 실패로 바꾼다 (확인 필요)", () => {
  const p = toApplyPayload({
    kind: "card", issuer: "nowhere", action: "approve", amount: 1, date: "2026-12-19", time: null,
    merchant: "x", installmentMonths: null,
  });
  assert.equal(p.kind, "failed");
});

test("무시·실패는 그대로", () => {
  assert.deepEqual(toApplyPayload({ kind: "ignored", reason: "결제금액 안내" }), { kind: "ignored", reason: "결제금액 안내" });
});
