/** 초대할 구글 이메일 정리: 앞뒤 공백 제거, 소문자. 형식이 아니면 null (DB 함수도 같은 검사를 한다). */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v.length < 3 || v.length > 254) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
}
