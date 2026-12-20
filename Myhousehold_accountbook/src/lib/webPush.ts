// 웹 푸시 보내기 (서버 전용). VAPID 키는 환경변수로만 받는다.
// 알림 내용·주소를 로그에 남기지 않는다.

import { sendNotification, setVapidDetails } from "web-push";
import type { ReminderPayload } from "./reminder";

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configured(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  setVapidDetails("https://myhousehold-accountbook.vercel.app", pub, priv);
  return true;
}

/** 보낸 결과의 HTTP 상태 코드 (보내지 못하면 0) */
export async function sendPush(target: PushTarget, payload: ReminderPayload): Promise<number> {
  if (!configured()) return 0;
  try {
    const res = await sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 2, urgency: "normal", timeout: 10_000 },
    );
    return res.statusCode;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    return typeof code === "number" ? code : 0;
  }
}

export function pushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}
