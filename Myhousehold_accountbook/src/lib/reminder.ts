// 정리 알림(웹 푸시) 공통 규칙 — PRD 8.3
// - 알림 시각은 정시 단위 (매시 정각에 예약 실행이 확인한다).
// - 알림 내용에는 금액·이름·가맹점을 넣지 않는다. 건수만.

export const REMINDER_URL = "/review";
export const DEFAULT_NOTIFY_HOUR = 22;

export type ReminderPayload = { title: string; body: string; url: string };

export function reminderPayload(pending: number): ReminderPayload {
  const n = Math.max(0, Math.trunc(pending));
  return {
    title: "우리집가계부",
    body: n > 0 ? `오늘 정리할 항목이 ${n}건 있어요.` : "오늘 정리할 거래가 없어요 ✓",
    url: n > 0 ? REMINDER_URL : "/",
  };
}

export function testPayload(): ReminderPayload {
  return { title: "우리집가계부", body: "테스트 알림이에요. 이 기기에서 정리 알림을 받을 수 있어요.", url: REMINDER_URL };
}

/** 푸시 서버가 '이 주소는 없어졌다'고 답한 경우 (구독 지움) */
export function isGoneStatus(status: number | undefined): boolean {
  return status === 404 || status === 410;
}

/** "22:00:00" 같은 DB 값 → 22 */
export function hourOf(time: string | null | undefined): number {
  const m = /^(\d{1,2}):/.exec(time ?? "");
  const h = m ? Number(m[1]) : NaN;
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : DEFAULT_NOTIFY_HOUR;
}

/** 폼 값 → 0~23 정수, 아니면 null */
export function parseHour(v: FormDataEntryValue | null): number | null {
  if (typeof v !== "string" || !/^\d{1,2}$/.test(v.trim())) return null;
  const h = Number(v.trim());
  return h >= 0 && h <= 23 ? h : null;
}

export function hourLabel(h: number): string {
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}시 (${String(h).padStart(2, "0")}:00)`;
}

/** 예약 실행 요청의 Authorization 헤더 → 64자리 16진수 비밀값, 아니면 null */
export function cronSecretFrom(header: string | null): string | null {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(header ?? "");
  return m ? m[1] : null;
}
