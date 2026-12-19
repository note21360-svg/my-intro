// 이름 다듬기 규칙: 앞뒤 공백을 지우고, 가운데 공백은 하나로, 1~최대 글자.
export const NICKNAME_MAX = 20;
export const CATEGORY_NAME_MAX = 20;
export const SELF_NAME_MAX = 20; // 본인 이름 (이체 판별용)

/** 저장할 수 있는 이름이면 다듬은 값을, 아니면 null을 돌려준다. */
export function normalizeName(input: unknown, max: number): string | null {
  if (typeof input !== "string") return null;
  const value = input.replace(/\s+/g, " ").trim();
  const length = [...value].length;
  if (length < 1 || length > max) return null;
  return value;
}

export function normalizeNickname(input: unknown): string | null {
  return normalizeName(input, NICKNAME_MAX);
}
