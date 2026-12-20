// 정리 알림 보내기 (PRD 8.3, 11장).
// Supabase 예약 실행(pg_cron)이 매시 정각에 부른다. 비밀값은 DB(Vault)가 직접 확인한다.
// 지금 시각이 알림 시각이고, 오늘 아직 안 보냈고, 정리할 항목이 있는 구성원의 기기에만 보낸다.
// 로그에는 건수·오류 코드만 남긴다.

import { createClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { cronSecretFrom, isGoneStatus, reminderPayload } from "@/lib/reminder";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { pushConfigured, sendPush } from "@/lib/webPush";

const json = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

type Target = { sub_id: string; endpoint: string; p256dh: string; auth: string; pending: number };

export async function POST(request: NextRequest) {
  const env = getPublicSupabaseEnv();
  if (!env || !pushConfigured()) return json(503, { ok: false, error: "not_configured" });

  const secret = cronSecretFrom(request.headers.get("authorization"));
  if (!secret) return json(401, { ok: false, error: "unauthorized" });

  const supabase = createClient(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("claim_reminders", { p_secret: secret });
  if (error) {
    if (error.code === "42501") return json(401, { ok: false, error: "unauthorized" });
    console.error("remind claim failed", error.code || "no_code");
    return json(500, { ok: false, error: "claim_failed" });
  }

  const targets = (data ?? []) as Target[];
  const results = await Promise.all(
    targets.map(async (t) => ({ id: t.sub_id, status: await sendPush(t, reminderPayload(t.pending)) })),
  );
  const sent = results.filter((r) => r.status >= 200 && r.status < 300).map((r) => r.id);
  const gone = results.filter((r) => isGoneStatus(r.status)).map((r) => r.id);

  if (sent.length || gone.length) {
    const rep = await supabase.rpc("report_reminders", { p_secret: secret, p_sent: sent, p_gone: gone });
    if (rep.error) console.error("remind report failed", rep.error.code || "no_code");
  }
  const failed = results.length - sent.length - gone.length;
  if (failed > 0) console.error("remind push failed", failed);

  return json(200, { ok: true, targets: results.length, sent: sent.length, gone: gone.length, failed });
}
