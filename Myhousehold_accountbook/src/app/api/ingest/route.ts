// 알림 수집 주소 (PRD 4장, 10.3): MacroDroid가 카드·은행 알림을 POST로 보낸다.
// - 유효한 기기 토큰(헤더)이 있을 때만 받는다. 토큰 확인과 저장은 DB 함수 하나(ingest_notification)가 한다.
// - 알림 원문, 금액, 이름, 토큰을 서버 로그에 출력하지 않는다 (CLAUDE.md 보안).

import { createClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { looksLikeDeviceToken } from "@/lib/deviceToken";
import { REQUEST_MAX_BYTES, parseIngestBody, tokenFromHeaders } from "@/lib/ingest";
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

  return json(200, { ok: true, source: input.source });
}

// 브라우저로 주소를 열었을 때: 동작 중인지만 알려준다.
export function GET() {
  return json(405, { ok: false, error: "use_post" });
}
