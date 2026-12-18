// 기기 토큰 (PRD 9장, 10.3). 원래 값은 화면에 한 번만 보여주고, DB에는 해시만 저장한다.

import { createHash, randomBytes } from "node:crypto";

export const DEVICE_NAME_MAX = 30;

/** 새 토큰: 무작위 32바이트(256비트)를 주소에 쓸 수 있는 글자로 (43자) */
export function generateDeviceToken(): string {
  return randomBytes(32).toString("base64url");
}

/** DB에 저장·비교하는 값: SHA-256 16진수 64자 */
export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** 토큰 모양 검사 (수집 주소에서 DB 조회 전에 거른다) */
export function looksLikeDeviceToken(input: unknown): input is string {
  return typeof input === "string" && /^[A-Za-z0-9_-]{43}$/.test(input);
}
