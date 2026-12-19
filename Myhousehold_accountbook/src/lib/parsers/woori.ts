// 우리카드 앱푸시 해석기 (PRD 5.3)
// 승인: [일시불.승인(1234)]12/17 22:54 / 32,000원 / 누적:136,000원 / 쿠팡(쿠페이)
// 가맹점명은 찍힌 그대로 둔다 (간편결제 표시 포함, PRD 5.7).

import { type Parsed, type RawInput, fail, joined, lines, parseAmount, parseInstallment, receivedKst, resolveMonthDay, validTime } from "./common.ts";

export function parseWoori(input: RawInput): Parsed {
  const all = joined(input);
  const head = /\[([^.\]]+)\.(승인|취소)\(\d{4}\)\]\s*(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})/.exec(all);
  if (!head) return fail("우리카드 승인/취소 머리글을 찾지 못함");
  const inst = parseInstallment(head[1]);
  if (inst === undefined) return fail("일시불/할부를 읽지 못함");
  const date = resolveMonthDay(head[3], head[4], receivedKst(input.receivedAt).date);
  const time = validTime(head[5], head[6]);
  if (!date || !time) return fail("없는 날짜·시각");

  const after = lines(all.slice(head.index + head[0].length));
  const aIdx = after.findIndex((l) => /^[\d,]+원$/.test(l));
  const amount = aIdx >= 0 ? parseAmount(after[aIdx].replace(/원$/, "")) : null;
  if (!amount) return fail("금액을 읽지 못함");
  const merchant = after.slice(aIdx + 1).find((l) => !/^누적/.test(l));
  if (!merchant) return fail("가맹점을 찾지 못함");

  return {
    kind: "card",
    issuer: "woori",
    action: head[2] === "승인" ? "approve" : "cancel",
    amount,
    date,
    time,
    merchant: merchant.trim(),
    installmentMonths: inst,
  };
}
