// 카카오뱅크 앱푸시 해석기 (PRD 5.4)
// 제목: 입금 10,000원 / 본문: 보낸사람 → 입출금통장(1111)  잔액 1,000,000원
// 제목: 출금 10,000원 / 본문: 입출금통장(2222) → 받는곳  잔액 188,000원
// 날짜가 없으므로 받은 날짜·시각을 쓴다. 잔액은 저장하지 않는다.

import { type Parsed, type RawInput, fail, parseAmount, receivedKst } from "./common.ts";

const ACCOUNT = /^(.+)\((\d{4})\)$/;

export function parseKakaobank(input: RawInput): Parsed {
  const t = /^(입금|출금)\s+([\d,]+)원$/.exec((input.title ?? "").trim());
  if (!t) return fail("제목이 '입금/출금 ○원' 모양이 아님");
  const amount = parseAmount(t[2]);
  if (!amount) return fail("금액을 읽지 못함");

  const body = (input.body ?? "").replace(/\s+잔액\s+[\d,]+원\s*$/, "").trim();
  const parts = body.split("→").map((s) => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return fail("본문이 '… → …' 모양이 아님");

  const direction = t[1] === "입금" ? "in" : "out";
  const [mine, other] = direction === "in" ? [parts[1], parts[0]] : [parts[0], parts[1]];
  const acc = ACCOUNT.exec(mine);
  if (!acc) return fail("내 계좌(별칭과 뒷 4자리)를 읽지 못함");

  const { date, time } = receivedKst(input.receivedAt);
  return {
    kind: "bank",
    bank: "kakaobank",
    direction,
    amount,
    date,
    time,
    counterparty: other,
    accountAlias: acc[1].trim(),
    accountLast4: acc[2],
  };
}
