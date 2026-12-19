// 출처별 해석기 고르기. 출처마다 따로 두어 하나가 깨져도 다른 것에 영향이 없다 (CLAUDE.md).
// 새 카드: 해석기 파일을 만들고 아래 목록에 한 줄 추가한다 (출처 이름은 sources.ts 규칙).

import { type Parsed, type RawInput, fail } from "./common.ts";
import { parseHyundai } from "./hyundai.ts";
import { parseHyundaiPush } from "./hyundaiPush.ts";
import { parseKakaobank } from "./kakaobank.ts";
import { parseSamsung } from "./samsung.ts";
import { parseWoori } from "./woori.ts";

export type { Parsed, RawInput } from "./common.ts";

export const PARSERS: Record<string, (input: RawInput) => Parsed> = {
  hyundai_sms: parseHyundai,
  hyundai_push: parseHyundaiPush,
  samsung_kakao: parseSamsung,
  woori_push: parseWoori,
  kakaobank_push: parseKakaobank,
};

export function parseNotification(source: string, input: RawInput): Parsed {
  const parser = Object.hasOwn(PARSERS, source) ? PARSERS[source] : undefined;
  if (!parser) return fail(source === "unknown" ? "출처를 모름" : "이 출처의 해석기가 아직 없음");
  try {
    return parser(input);
  } catch {
    return fail("해석 중 오류");
  }
}
