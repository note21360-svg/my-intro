// 현대카드 문자 해석기 (PRD 5.1)
// 승인: [Web발신] / 현대 모빌리티 승인 / 이*우 / 76,000원 일시불 / 09/26 10:27 / 주식회사가나다라( / 누적415,000원
// 가맹점은 잘려서 오므로 그대로 두고 끝의 "("만 지운다. 누적 금액은 쓰지 않는다.

import { type Parsed, type RawInput, fail, joined, lines, parseAmount, parseInstallment, receivedKst, resolveMonthDay, validTime } from "./common.ts";

export function parseHyundai(input: RawInput): Parsed {
  const ls = lines(joined(input)).filter((l) => l !== "[Web발신]");
  const head = ls.findIndex((l) => /^현대\s*\S*\s*(승인|취소)$/.test(l));
  if (head < 0) return fail("현대카드 승인/취소 줄을 찾지 못함");
  const hm = /^현대\s*(\S*?)\s*(승인|취소)$/.exec(ls[head])!;
  const rest = ls.slice(head + 1);

  const amountIdx = rest.findIndex((l) => /^[\d,]+원\s/.test(l) || /^[\d,]+원$/.test(l));
  if (amountIdx < 0) return fail("금액 줄을 찾지 못함");
  const am = /^([\d,]+)원\s*(.*)$/.exec(rest[amountIdx])!;
  const amount = parseAmount(am[1]);
  if (!amount) return fail("금액을 읽지 못함");
  const inst = parseInstallment(am[2]);
  if (inst === undefined) return fail("일시불/할부를 읽지 못함");

  const dt = rest[amountIdx + 1] ? /^(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})$/.exec(rest[amountIdx + 1]) : null;
  if (!dt) return fail("승인 날짜·시각을 읽지 못함");
  const date = resolveMonthDay(dt[1], dt[2], receivedKst(input.receivedAt).date);
  const time = validTime(dt[3], dt[4]);
  if (!date || !time) return fail("없는 날짜·시각");

  const merchantLine = rest[amountIdx + 2];
  if (!merchantLine || merchantLine.startsWith("누적")) return fail("가맹점을 찾지 못함");
  const merchant = merchantLine.replace(/\($/, "").trim();
  if (!merchant) return fail("가맹점이 비어 있음");

  return {
    kind: "card",
    issuer: "hyundai",
    action: hm[2] === "승인" ? "approve" : "cancel",
    amount,
    date,
    time,
    merchant,
    installmentMonths: inst,
    cardName: hm[1] || undefined,
  };
}
