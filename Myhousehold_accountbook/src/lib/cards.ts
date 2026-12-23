// 사람별 카드 (PRD 8.1, 8.2). 직접 입력할 때 로그인한 사람의 카드만 결제수단으로 보인다.
// 카드 이름은 자동 수집 결제수단 이름(sources.ts)과 같게 써야 통계·중복 확인에서 같은 카드로 묶인다.

import { MANUAL_PAYMENT_METHODS } from "./entry.ts";
import { CARD_PAYMENT_METHODS } from "./sources.ts";

export const CARD_NAME_MAX = 20;
/** 설정에서 눌러서 추가하는 카드 (그 밖의 카드는 이름을 직접 입력) */
export const CARD_PRESETS = ["현대카드", "삼성카드", "우리카드", "하나카드", "국민카드"] as const;

/** 입력한 카드 이름 정리: 앞뒤·겹친 공백 정리, 1~20자, '현금'·'기타결제'·'온누리상품권'은 안 됨. 틀리면 null */
export function normalizeCardName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.trim().replace(/\s+/g, " ");
  if (!name || Array.from(name).length > CARD_NAME_MAX) return null;
  const reserved: readonly string[] = [...MANUAL_PAYMENT_METHODS, "온누리상품권"];
  if (reserved.includes(name)) return null;
  return name;
}

/** 알림 자동 수집이 되는 카드인지: 해석기가 있는 카드사 + 그 사람 폰에 사용 중인 기기 토큰이 있을 때 */
export function isAutoCollected(name: string, hasActiveDevice: boolean): boolean {
  return hasActiveDevice && CARD_PAYMENT_METHODS.includes(name);
}

/** 직접 입력 결제수단 칩: 현금·기타결제 + 내 카드 (+ 고치는 거래가 이미 쓰는 결제수단). 중복 없이 순서 유지 */
export function paymentChoices(myCards: readonly string[], ...extra: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const m of [...MANUAL_PAYMENT_METHODS, ...myCards, ...extra]) {
    if (m && !out.includes(m)) out.push(m);
  }
  return out;
}
