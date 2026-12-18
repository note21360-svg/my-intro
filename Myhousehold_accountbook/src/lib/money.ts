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

/**
 * 좁은 칸(달력)용 짧은 표시. 반올림은 표시할 때만.
 * 800 → "800" / 9,500 → "9.5천" / 15,300 → "1.5만" / 150,000 → "15만" / 1,234,567 → "123만"
 */
export function formatWonShort(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const a = Math.abs(Math.round(amount));
  if (a < 1_000) return `${sign}${a}`;
  if (a < 10_000) return `${sign}${Math.round(a / 100) / 10}천`;
  const man = a / 10_000;
  const text = man < 10 ? (Math.round(man * 10) / 10).toString() : Math.round(man).toLocaleString("ko-KR");
  return `${sign}${text}만`;
}
