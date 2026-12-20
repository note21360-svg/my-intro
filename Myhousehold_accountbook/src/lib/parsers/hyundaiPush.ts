// 현대카드 앱 알림 해석기 (PRD 5.1 '앱 알림'). 문자 해석기(hyundai.ts)와 따로 둔다.
// 알림창 모습 (실기기, 펼친 상태): 제목 '현대카드'
//   본문 1줄: 이*우 님, 현대 모빌리티 승인 1,000원 일시불, 12/19 15:59   (취소는 '승인취소')
//   본문 2줄: 가맹점,  3줄: 누적…원 (쓰지 않음)

import { type Parsed, type RawInput, fail, joined, lines, parseAmount, parseInstallment, receivedKst, resolveMonthDay, validTime } from "./common.ts";

const HEAD = /^(?:.*?님,\s*)?현대\s*(\S*?)\s*(승인취소|승인|취소)\s+([\d,]+)원\s*([^,]*),\s*(\d{2})\/(\d{2})\s+(\d{1,2}):(\d{2})$/;

export function parseHyundaiPush(input: RawInput): Parsed {
  const ls = lines(joined(input));
  const head = ls.findIndex((l) => HEAD.test(l));
  if (head < 0) return fail("현대카드 승인/취소 줄을 찾지 못함");
  const m = HEAD.exec(ls[head])!;

  const amount = parseAmount(m[3]);
  if (!amount) return fail("금액을 읽지 못함");
  const inst = parseInstallment(m[4]);
  if (inst === undefined) return fail("일시불/할부를 읽지 못함");
  const date = resolveMonthDay(m[5], m[6], receivedKst(input.receivedAt).date);
  const time = validTime(m[7], m[8]);
  if (!date || !time) return fail("없는 날짜·시각");

  // 가맹점: 머리 줄 다음의 첫 줄 (누적 줄이 아님). 잘려 올 수 있으므로 끝의 '('만 지운다.
  const merchantLine = ls[head + 1];
  if (!merchantLine || merchantLine.startsWith("누적")) return fail("가맹점을 찾지 못함");
  const merchant = merchantLine.replace(/\($/, "").trim();
  if (!merchant) return fail("가맹점이 비어 있음");

  return {
    kind: "card",
    issuer: "hyundai",
    action: m[2] === "승인" ? "approve" : "cancel",
    amount,
    date,
    time,
    merchant,
    installmentMonths: inst,
    cardName: m[1] || undefined,
  };
}
