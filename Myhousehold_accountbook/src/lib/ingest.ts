// 수집 주소(/api/ingest)로 들어온 요청을 '출처·제목·본문'으로 바꾸는 규칙 (PRD 4장).
// MacroDroid는 알림의 제목과 본문을 따로 보낸다. 형식이 깨져 와도 원문은 버리지 않는다(PRD 2장 원칙 4).

export type IngestSource =
  | "hyundai_sms"
  | "hyundai_push"
  | "samsung_kakao"
  | "woori_push"
  | "kakaobank_push"
  | "unknown";

export const TITLE_MAX = 500;
export const BODY_MAX = 4000;
export const REQUEST_MAX_BYTES = 20_000;

const ALIASES: Record<string, IngestSource> = {
  hyundai: "hyundai_sms",
  hyundai_sms: "hyundai_sms",
  hyundai_push: "hyundai_push", // 현대카드 앱 알림 (문자 대신)
  samsung: "samsung_kakao",
  samsung_kakao: "samsung_kakao",
  woori: "woori_push",
  woori_push: "woori_push",
  kakaobank: "kakaobank_push",
  kakaobank_push: "kakaobank_push",
};

export function normalizeSource(input: unknown): IngestSource {
  if (typeof input !== "string") return "unknown";
  return ALIASES[input.trim().toLowerCase()] ?? "unknown";
}

/** 요청 헤더에서 기기 토큰 꺼내기: "Authorization: Bearer …" 또는 "X-Device-Token: …" (주소에는 넣지 않는다: 접속 기록에 남음) */
export function tokenFromHeaders(
  get: (name: string) => string | null,
): string | null {
  const auth = get("authorization");
  if (auth) {
    const m = /^Bearer\s+(\S+)\s*$/i.exec(auth);
    if (m) return m[1];
  }
  const t = get("x-device-token");
  return t ? t.trim() : null;
}

export type IngestInput = { source: IngestSource; title: string; body: string };

/**
 * MacroDroid는 알림 글자를 JSON 안에 그대로 끼워 넣어서, 줄바꿈·탭이 날것으로 들어오면 JSON이 깨진다.
 * 그대로 읽어 보고, 실패하면 날것 줄바꿈·탭만 바꿔서 한 번 더 읽는다. (따옴표가 섞이면 실패 → 원문 전체 보관)
 */
function parseLooseJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    const fixed = raw.replace(/\r\n|\n|\r|\t/g, (c) =>
      c === "\t" ? "\\t" : "\\n",
    );
    return JSON.parse(fixed) as Record<string, unknown>;
  }
}

function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

/**
 * 요청 본문 해석.
 * - JSON: {"source","title","body"} (body 대신 text도 받음)
 * - 폼(application/x-www-form-urlencoded): 같은 이름
 * - 그 밖(글자 그대로, 또는 깨진 JSON): 전체를 본문으로 저장
 * 출처는 본문 값이 없으면 주소의 ?source= 를 쓴다.
 */
export function parseIngestBody(
  contentType: string | null,
  raw: string,
  querySource: string | null,
): IngestInput {
  const ct = (contentType ?? "").toLowerCase();
  let source: unknown = null;
  let title = "";
  let body = "";
  let parsed = false;

  if (ct.includes("application/json") || /^\s*\{/.test(raw)) {
    try {
      const j = parseLooseJson(raw);
      if (j && typeof j === "object" && !Array.isArray(j)) {
        source = j.source;
        title = str(j.title);
        body = str(j.body) || str(j.text);
        parsed = true;
      }
    } catch {
      parsed = false;
    }
  } else if (ct.includes("application/x-www-form-urlencoded")) {
    const f = new URLSearchParams(raw);
    source = f.get("source");
    title = f.get("title") ?? "";
    body = f.get("body") ?? f.get("text") ?? "";
    parsed = true;
  }

  if (!parsed) body = raw;

  return {
    source: normalizeSource(source ?? querySource),
    title: title.slice(0, TITLE_MAX),
    body: body.slice(0, BODY_MAX),
  };
}
