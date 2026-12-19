import assert from "node:assert/strict";
import test from "node:test";
import { BODY_MAX, normalizeSource, parseIngestBody, tokenFromHeaders } from "./ingest.ts";

// 모든 값은 가짜 (카드번호·이름·금액)
const SAMSUNG = "삼성1234승인 이*우 / 214,000원 일시불 / 12/03 10:27 (주)대한항공 / 누적729,000원";

test("출처 이름: 짧은 이름과 정식 이름을 받고, 모르는 값은 unknown", () => {
  assert.equal(normalizeSource("samsung"), "samsung_kakao");
  assert.equal(normalizeSource(" KakaoBank "), "kakaobank_push");
  assert.equal(normalizeSource("hyundai_sms"), "hyundai_sms");
  assert.equal(normalizeSource("woori"), "woori_push");
  assert.equal(normalizeSource("evil"), "unknown");
  assert.equal(normalizeSource("hana_sms"), "hana_sms"); // 목록에 없는 카드도 원문은 저장 (해석기 없으면 확인 필요)
  assert.equal(normalizeSource("hana_fax"), "unknown");
  assert.equal(normalizeSource("x_sms"), "unknown");
  assert.equal(normalizeSource("<script>_sms"), "unknown");
  assert.equal(normalizeSource(undefined), "unknown");
});

test("토큰: Bearer 또는 X-Device-Token 헤더", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  assert.equal(tokenFromHeaders(h({ authorization: "Bearer abc" })), "abc");
  assert.equal(tokenFromHeaders(h({ authorization: "bearer  abc " })), "abc");
  assert.equal(tokenFromHeaders(h({ "x-device-token": " xyz " })), "xyz");
  assert.equal(tokenFromHeaders(h({ authorization: "Basic abc" })), null);
  assert.equal(tokenFromHeaders(h({})), null);
});

test("JSON 본문: 제목과 본문을 따로 받는다 (카카오뱅크)", () => {
  const r = parseIngestBody(
    "application/json",
    JSON.stringify({ source: "kakaobank", title: "입금 10,000원", body: "보낸사람 → 입출금통장(1111)  잔액 1,000,000원" }),
    null,
  );
  assert.deepEqual(r, { source: "kakaobank_push", title: "입금 10,000원", body: "보낸사람 → 입출금통장(1111)  잔액 1,000,000원" });
});

test("JSON의 text도 본문으로, 출처가 없으면 주소의 ?source=", () => {
  const r = parseIngestBody("application/json", JSON.stringify({ text: SAMSUNG }), "samsung");
  assert.equal(r.source, "samsung_kakao");
  assert.equal(r.body, SAMSUNG);
});

test("깨진 JSON(따옴표·줄바꿈이 그대로 들어옴)도 원문 전체를 본문으로 저장한다", () => {
  const raw = '{"title":"삼성카드","body":"[삼성카드]1234취소\n11/29 "쿠팡"\n-4,090원"}';
  const r = parseIngestBody("application/json", raw, "samsung");
  assert.equal(r.source, "samsung_kakao");
  assert.equal(r.title, "");
  assert.equal(r.body, raw);
});

test("폼 형식", () => {
  const f = new URLSearchParams({ source: "woori", title: "우리카드", body: "[일시불.승인(1234)]12/17 22:54 / 32,000원" });
  const r = parseIngestBody("application/x-www-form-urlencoded", f.toString(), null);
  assert.deepEqual(r, { source: "woori_push", title: "우리카드", body: "[일시불.승인(1234)]12/17 22:54 / 32,000원" });
});

test("글자 그대로(text/plain): 전체가 본문, 출처는 주소에서", () => {
  const r = parseIngestBody("text/plain", "[Web발신] / 현대 모빌리티 승인 / 이*우 / 76,000원 일시불", "hyundai");
  assert.equal(r.source, "hyundai_sms");
  assert.equal(r.body, "[Web발신] / 현대 모빌리티 승인 / 이*우 / 76,000원 일시불");
});

test("너무 긴 본문은 앞부분만 저장 (DB 한도)", () => {
  const r = parseIngestBody("text/plain", "가".repeat(BODY_MAX + 10), null);
  assert.equal(r.body.length, BODY_MAX);
});

test("JSON 안에 날것 줄바꿈이 있어도 제목과 본문을 나눠 읽는다 (MacroDroid)", () => {
  const raw = '{"source":"samsung","title":"삼성카드","body":"[삼성카드]1234취소\n11/29 쿠팡\n-4,090원"}';
  const r = parseIngestBody("application/json", raw, null);
  assert.equal(r.source, "samsung_kakao");
  assert.equal(r.title, "삼성카드");
  assert.equal(r.body, "[삼성카드]1234취소\n11/29 쿠팡\n-4,090원");
});

test("현대카드 앱 알림 출처 이름", () => {
  assert.equal(normalizeSource("hyundai_push"), "hyundai_push");
  assert.equal(normalizeSource("hyundai"), "hyundai_sms");
});
