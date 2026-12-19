// 알림 수집 주소 (PRD 4장, 10.3): MacroDroid가 카드·은행 알림을 POST로 보낸다.
// - 유효한 기기 토큰(헤더)이 있을 때만 받는다. 원문 저장(ingest_notification) → 해석 → 거래 저장(apply_parsed_notification).
// - 알림 원문, 금액, 이름, 토큰을 서버 로그에 출력하지 않는다 (CLAUDE.md 보안).

import { createClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { looksLikeDeviceToken } from "@/lib/deviceToken";
import { REQUEST_MAX_BYTES, parseIngestBody, tokenFromHeaders } from "@/lib/ingest";
import { toApplyPayload } from "@/lib/ingestApply";
import { parseNotification } from "@/lib/parsers";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

const json = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const env = getPublicSupabaseEnv();
  if (!env) return json(503, { ok: false, error: "not_configured" });

  const token = tokenFromHeaders((n) => request.headers.get(n));
  if (!looksLikeDeviceToken(token)) return json(401, { ok: false, error: "invalid_token" });

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > REQUEST_MAX_BYTES) return json(413, { ok: false, error: "too_large" });

  const input = parseIngestBody(
    request.headers.get("content-type"),
    raw,
    request.nextUrl.searchParams.get("source"),
  );
  if (!input.title.trim() && !input.body.trim()) return json(400, { ok: false, error: "empty" });

  const supabase = createClient(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("ingest_notification", {
    p_token: token,
    p_source: input.source,
    p_title: input.title,
    p_body: input.body,
  });

  if (error) {
    // 오류 코드만 남긴다 (내용 없음)
    console.error("ingest failed", error.code || "no_code");
    return json(500, { ok: false, error: "save_failed" });
  }
  if (!data) return json(401, { ok: false, error: "invalid_token" });

  // 원문은 저장됐다. 이제 해석해서 거래로 바꾼다. 여기서 실패해도 원문은 '대기'로 남는다.
  const parsed = parseNotification(input.source, {
    title: input.title || null,
    body: input.body || null,
    receivedAt: new Date(),
  });
  const applied = await supabase.rpc("apply_parsed_notification", {
    p_token: token,
    p_raw_id: data,
    p_parsed: toApplyPayload(parsed),
  });
  if (applied.error) {
    console.error("apply failed", applied.error.code || "no_code");
    return json(200, { ok: true, source: input.source, result: "pending" });
  }

  return json(200, { ok: true, source: input.source, result: applied.data ?? "pending" });
}

// 브라우저로 주소를 열었을 때: 동작 중인지만 알려준다.
export function GET() {
  return json(405, { ok: false, error: "use_post" });
}
