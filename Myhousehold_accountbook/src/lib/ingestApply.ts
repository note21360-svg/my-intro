// 해석 결과 → DB 함수(apply_parsed_notification)에 넘길 값.
// 결제수단 이름은 sources.ts 목록에서 붙인다 (새 카드를 붙여도 DB 함수는 그대로).

import type { Parsed } from "./parsers/common.ts";
import { PROVIDERS } from "./sources.ts";

export type ApplyPayload = Record<string, unknown>;

export function toApplyPayload(p: Parsed): ApplyPayload {
  if (p.kind === "card" || p.kind === "onnuri") {
    const provider = PROVIDERS[p.issuer];
    if (!provider) return { kind: "failed", reason: "카드 목록에 없는 카드사" };
    return { ...p, paymentMethod: provider.paymentMethod };
  }
  if (p.kind === "bank") {
    const provider = PROVIDERS[p.bank];
    if (!provider) return { kind: "failed", reason: "목록에 없는 은행" };
    return { ...p, paymentMethod: provider.paymentMethod };
  }
  return { ...p };
}
