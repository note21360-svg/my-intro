// 해석 결과를 한 줄 설명으로 (받은 알림 화면의 '해석 미리보기')

import { formatWon } from "../money.ts";
import { providerName } from "../sources.ts";
import type { Parsed } from "./common.ts";

export function describeParsed(p: Parsed): { tone: "ok" | "ignored" | "failed"; text: string } {
  switch (p.kind) {
    case "card": {
      const when = `${Number(p.date.slice(5, 7))}/${Number(p.date.slice(8))}${p.time ? ` ${p.time}` : ""}`;
      const inst = p.installmentMonths ? `${p.installmentMonths}개월` : "일시불";
      return {
        tone: "ok",
        text: `${providerName(p.issuer)} ${p.action === "approve" ? "승인" : "취소"} ${formatWon(p.amount)} · ${when} · ${p.merchant} · ${inst}`,
      };
    }
    case "onnuri":
      return { tone: "ok", text: `온누리상품권 사용 ${formatWon(p.amount)} (같은 금액 ${providerName(p.issuer)} 승인에 붙임)` };
    case "bank":
      return {
        tone: "ok",
        text: `${providerName(p.bank)} ${p.direction === "in" ? "입금" : "출금"} ${formatWon(p.amount)} · ${p.time} · ${p.direction === "in" ? "보낸 사람" : "받는 곳"} ${p.counterparty} · ${p.accountAlias}(${p.accountLast4})`,
      };
    case "ignored":
      return { tone: "ignored", text: `무시됨 · ${p.reason}` };
    case "failed":
      return { tone: "failed", text: `해석 실패 → 확인 필요 · ${p.reason}` };
  }
}
