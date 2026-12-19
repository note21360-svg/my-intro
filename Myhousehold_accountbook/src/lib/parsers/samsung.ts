// 삼성카드 카카오톡 알림톡 해석기 (PRD 5.2)
// 제목은 채팅방 이름 '삼성카드', 본문이 메시지. 승인·취소·온누리 사용만 거래 정보이고,
// 결제금액 안내·광고·결제일 안내 등은 '무시됨'. '승인/취소'+금액이 있는데 못 읽으면 '실패'(확인 필요).

import { type Parsed, type RawInput, fail, ignore, lines, parseAmount, parseInstallment, receivedKst, resolveMonthDay, validTime } from "./common.ts";

export function parseSamsung(input: RawInput): Parsed {
  const text = (input.body && input.body.trim()) || input.title || "";
  const ls = lines(text);
  const all = ls.join("\n");
  const received = receivedKst(input.receivedAt).date;

  // 온누리상품권 사용: [삼성카드]32,000원 승인(온누리상품권 32,000원 사용)
  const on = /\[삼성카드\]\s*([\d,]+)원\s*승인\(온누리상품권\s*([\d,]+)원\s*사용\)/.exec(all);
  if (on) {
    const amount = parseAmount(on[1]);
    return amount ? { kind: "onnuri", issuer: "samsung", amount } : fail("온누리 금액을 읽지 못함");
  }

  // 승인: 삼성1234승인 이*우 / 214,000원 일시불 / 12/03 10:27 (주)대한항공 / 누적729,000원
  // 취소(실기기 모양): 삼성1234취소 이*우 / -31,800원 일시불 / 12/19 15:45 쿠팡 / 누적…원  (금액 앞 '-', 시각 있음)
  const head = /삼성\d{4}(승인|취소)/.exec(all);
  if (head) {
    const action = head[1] === "승인" ? "approve" : "cancel";
    const amountLine = ls.find((l) => /^-?[\d,]+원\s+\S/.test(l));
    const am = amountLine ? /^-?([\d,]+)원\s+(.*)$/.exec(amountLine) : null;
    const amount = am ? parseAmount(am[1]) : null;
    if (!am || !amount) return fail(`삼성카드 ${head[1]} 금액을 읽지 못함`);
    const inst = parseInstallment(am[2]);
    if (inst === undefined) return fail("일시불/할부를 읽지 못함");
    const dtLine = ls.find((l) => /^\d{2}\/\d{2}\s+\d{2}:\d{2}\s+\S/.test(l));
    const dt = dtLine ? /^(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})\s+(.+)$/.exec(dtLine) : null;
    if (!dt) return fail(`${head[1]} 날짜·시각·가맹점을 읽지 못함`);
    const date = resolveMonthDay(dt[1], dt[2], received);
    const time = validTime(dt[3], dt[4]);
    if (!date || !time) return fail("없는 날짜·시각");
    return { kind: "card", issuer: "samsung", action, amount, date, time, merchant: dt[5].trim(), installmentMonths: inst };
  }

  // 취소(PRD 예시 모양): [삼성카드]1234취소 / 11/29 쿠팡 / -4,090원  (시각 없음)
  if (/\[삼성카드\]\s*\d{4}취소/.test(all)) {
    const dLine = ls.find((l) => /^\d{2}\/\d{2}\s+\S/.test(l));
    const d = dLine ? /^(\d{2})\/(\d{2})\s+(.+)$/.exec(dLine) : null;
    const aLine = ls.find((l) => /^-?[\d,]+원$/.test(l));
    const amount = aLine ? parseAmount(aLine.replace(/^-/, "").replace(/원$/, "")) : null;
    if (!d || !amount) return fail("삼성카드 취소 날짜·가맹점·금액을 읽지 못함");
    const date = resolveMonthDay(d[1], d[2], received);
    if (!date) return fail("없는 날짜");
    return { kind: "card", issuer: "samsung", action: "cancel", amount, date, time: null, merchant: d[3].trim(), installmentMonths: null };
  }

  // 결제금액 안내 (두 가지 모양)
  if (/결제금액/.test(all)) return ignore("결제금액 안내");

  // 승인/취소 + 금액이 있는데 위 모양이 아니면 놓치지 않게 실패(확인 필요)
  if (/(승인|취소)/.test(all) && /[\d,]+원/.test(all)) return fail("승인/취소 알림으로 보이지만 모양이 다름");

  return ignore("거래가 아닌 메시지 (광고·안내)");
}
