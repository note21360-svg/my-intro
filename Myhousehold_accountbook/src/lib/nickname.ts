// 닉네임(구성원 이름) 규칙: 앞뒤 공백을 지우고 1~20자.
export const NICKNAME_MAX = 20;

/** 저장할 수 있는 닉네임이면 다듬은 값을, 아니면 null을 돌려준다. */
export function normalizeNickname(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.replace(/\s+/g, " ").trim();
  const length = [...value].length;
  if (length < 1 || length > NICKNAME_MAX) return null;
  return value;
}
