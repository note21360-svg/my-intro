// 모든 요청 앞에서 로그인 세션을 갱신하고, 로그인하지 않았으면 로그인 화면으로 보낸다.
// 우리집 구성원인지는 각 화면에서 DB(행 단위 보안)로 다시 확인한다.

import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

// /api/ingest: 로그인 대신 기기 토큰으로 확인하는 알림 수집 주소
// /api/cron: 예약 실행용 비밀값으로 확인하는 정리 알림 주소, /sw.js: 알림용 서비스 워커
const PUBLIC_PATHS = ["/login", "/auth", "/api/ingest", "/api/cron", "/sw.js"];

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // 아직 Supabase 설정 전이면 그대로 통과 (화면에서 '설정 필요' 안내)
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  if (!loggedIn && !isPublic) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = "";
    return NextResponse.redirect(to);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
