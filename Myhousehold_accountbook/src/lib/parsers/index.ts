// 출처별 해석기 고르기. 출처마다 따로 두어 하나가 깨져도 다른 것에 영향이 없다 (CLAUDE.md).

import type { IngestSource } from "../ingest.ts";
import { type Parsed, type RawInput, fail } from "./common.ts";
import { parseHyundai } from "./hyundai.ts";
import { parseKakaobank } from "./kakaobank.ts";
import { parseSamsung } from "./samsung.ts";
import { parseWoori } from "./woori.ts";

export type { Parsed, RawInput } from "./common.ts";

export function parseNotification(source: IngestSource | string, input: RawInput): Parsed {
  try {
    switch (source) {
      case "hyundai_sms":
        return parseHyundai(input);
      case "hyundai_push":
        // 실기기 알림 원문을 받은 뒤 PRD 5.1에 모양을 적고 해석기를 만든다 (추측해서 만들지 않음)
        return fail("현대카드 앱 알림 해석기 준비 중");
      case "samsung_kakao":
        return parseSamsung(input);
      case "woori_push":
        return parseWoori(input);
      case "kakaobank_push":
        return parseKakaobank(input);
      default:
        return fail("출처를 모름");
    }
  } catch {
    return fail("해석 중 오류");
  }
}
