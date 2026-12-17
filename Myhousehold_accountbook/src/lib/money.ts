/**
 * 금액 — 원 단위 정수로만 저장한다. 나눗셈 결과는 화면에 보여줄 때만 반올림한다.
 */

/** 저장 가능한 금액인지 검사한다(원 단위 정수). */
export function assertWon(amount: number): number {
  if (!Number.isSafeInteger(amount)) {
    throw new Error(`금액은 원 단위 정수여야 합니다: ${amount}`);
  }
  return amount;
}

/** 표시용: 반올림 후 천 단위 쉼표. 96774.19 → "96,774원" */
export function formatWon(amount: number): string {
  const rounded = Math.round(amount);
  // -0 방지
  const value = rounded === 0 ? 0 : rounded;
  return `${value.toLocaleString("ko-KR")}원`;
}
