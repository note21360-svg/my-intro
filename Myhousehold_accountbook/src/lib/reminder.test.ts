import { test } from "node:test";
import assert from "node:assert/strict";
import { cronSecretFrom, hourLabel, hourOf, isGoneStatus, parseHour, reminderPayload } from "./reminder.ts";

test("알림 문구: 건수만, 정리 화면으로", () => {
  const p = reminderPayload(3);
  assert.equal(p.body, "오늘 정리할 항목이 3건 있어요.");
  assert.equal(p.url, "/review");
  assert.equal(reminderPayload(0).body, "오늘 정리할 거래가 없어요 ✓");
  assert.equal(reminderPayload(0).url, "/"); // 0건이면 홈으로
});

test("없어진 구독 판정", () => {
  assert.equal(isGoneStatus(404), true);
  assert.equal(isGoneStatus(410), true);
  assert.equal(isGoneStatus(201), false);
  assert.equal(isGoneStatus(429), false);
  assert.equal(isGoneStatus(undefined), false);
});

test("시각 읽기·검사", () => {
  assert.equal(hourOf("22:00:00"), 22);
  assert.equal(hourOf("07:00:00"), 7);
  assert.equal(hourOf(null), 22);
  assert.equal(parseHour("23"), 23);
  assert.equal(parseHour("0"), 0);
  assert.equal(parseHour("24"), null);
  assert.equal(parseHour("22:30"), null);
  assert.equal(parseHour(null), null);
  assert.equal(hourLabel(22), "오후 10시 (22:00)");
  assert.equal(hourLabel(0), "오전 12시 (00:00)");
  assert.equal(hourLabel(12), "오후 12시 (12:00)");
});

test("예약 실행 비밀값 헤더", () => {
  const s = "ab".repeat(32);
  assert.equal(cronSecretFrom(`Bearer ${s}`), s);
  assert.equal(cronSecretFrom("Bearer short"), null);
  assert.equal(cronSecretFrom(null), null);
  assert.equal(cronSecretFrom(s), null);
});
