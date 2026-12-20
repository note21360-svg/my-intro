"use server";

// 정리 알림 설정 (PRD 8.3): 구성원별 시각·사용 여부, 이 기기 구독 저장·해제, 테스트 알림.
// 구독 주소·키는 로그에 남기지 않는다.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isGoneStatus, parseHour, testPayload } from "@/lib/reminder";
import { createClient } from "@/lib/supabase/server";
import { pushConfigured, sendPush } from "@/lib/webPush";

export async function updateReminder(formData: FormData) {
  const hour = parseHour(formData.get("notify_hour"));
  if (hour === null) redirect("/settings?error=reminder");
  const enabled = formData.get("notify_enabled") === "on";

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");

  const { error } = await supabase
    .from("members")
    .update({ notify_enabled: enabled, notify_time: `${String(hour).padStart(2, "0")}:00` })
    .eq("user_id", userId);
  if (error) redirect("/settings?error=save");
  redirect("/?done=reminder");
}

export type PushResult = { ok: boolean; message: string };

type SubJson = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

export async function savePushSubscription(sub: SubJson, label: string): Promise<PushResult> {
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!endpoint.startsWith("https://") || !p256dh || !auth) return { ok: false, message: "이 기기의 알림 정보를 읽지 못했어요." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_label: label.slice(0, 60),
  });
  if (error) {
    console.error("push subscribe failed", error.code || "no_code");
    return { ok: false, message: "저장하지 못했어요. 잠시 후 다시 해 주세요." };
  }
  revalidatePath("/settings");
  return { ok: true, message: "이 기기에서 정리 알림을 받아요." };
}

export async function removePushSubscription(endpoint: string): Promise<PushResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) return { ok: false, message: "끄지 못했어요. 잠시 후 다시 해 주세요." };
  revalidatePath("/settings");
  return { ok: true, message: "이 기기 알림을 껐어요." };
}

export async function sendTestPush(): Promise<PushResult> {
  if (!pushConfigured()) return { ok: false, message: "서버 알림 설정(VAPID 키)이 아직 없어요." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .returns<{ id: string; endpoint: string; p256dh: string; auth: string }[]>();
  if (error) return { ok: false, message: "기기 목록을 불러오지 못했어요." };
  const subs = data ?? [];
  if (subs.length === 0) return { ok: false, message: "알림 받는 기기가 없어요. 먼저 '이 기기에서 알림 받기'를 눌러 주세요." };

  const results = await Promise.all(subs.map(async (s) => ({ id: s.id, status: await sendPush(s, testPayload()) })));
  const gone = results.filter((r) => isGoneStatus(r.status)).map((r) => r.id);
  if (gone.length) await supabase.from("push_subscriptions").delete().in("id", gone);
  const sent = results.filter((r) => r.status >= 200 && r.status < 300).length;
  revalidatePath("/settings");
  if (sent === 0) return { ok: false, message: "보내지 못했어요. 기기 알림을 다시 켜 주세요." };
  return { ok: true, message: `테스트 알림을 ${sent}대 기기에 보냈어요. 몇 초 안에 와요.` };
}
