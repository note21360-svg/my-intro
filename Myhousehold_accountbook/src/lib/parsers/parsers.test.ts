// 해석기 자동 테스트: PRD 5장 예시 + 실기기에서 받은 모양.
// 카드번호 뒷자리·이름·금액·계좌·잔액은 모두 가짜 값이다 (CLAUDE.md).

import assert from "node:assert/strict";
import test from "node:test";
import { parseNotification } from "./index.ts";
import { resolveMonthDay } from "./common.ts";

// 한국 시간으로 받은 시각 만들기 (KST = UTC+9)
const at = (kst: string) => new Date(`${kst}+09:00`);

// ── 공통: 연도 규칙 ──
test("연도 없는 MM/DD: 받은 해, 받은 날보다 뒤면 전년도 (1월에 받은 12/30)", () => {
  assert.equal(resolveMonthDay("12", "30", "2027-01-02"), "2026-12-30");
  assert.equal(resolveMonthDay("01", "02", "2027-01-02"), "2027-01-02");
  assert.equal(resolveMonthDay("09", "26", "2026-12-19"), "2026-09-26");
  assert.equal(resolveMonthDay("02", "30", "2027-03-01"), null);
});

// ── 현대카드 문자 (PRD 5.1) ──
test("현대카드 승인 (PRD 예시): 금액·일시불·날짜·시각·가맹점(끝 '(' 지움)·카드명", () => {
  const r = parseNotification("hyundai_sms", {
    title: null,
    body: "[Web발신] / 현대 모빌리티 승인 / 홍*동 / 76,000원 일시불 / 09/26 10:27 / 주식회사가나다라( / 누적415,000원",
    receivedAt: at("2026-09-26T10:27:30"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "hyundai", action: "approve", amount: 76000, date: "2026-09-26", time: "10:27",
    merchant: "주식회사가나다라", installmentMonths: null, cardName: "모빌리티",
  });
});

test("현대카드 취소 (PRD 예시), 실제 문자처럼 줄바꿈으로 와도 같다", () => {
  const r = parseNotification("hyundai_sms", {
    title: "",
    body: "[Web발신]\n현대 모빌리티 취소\n홍*동\n150,000원 일시불\n09/26 10:27\n주식회사가나다라(\n누적265,000원",
    receivedAt: at("2026-09-26T11:00:00"),
  });
  assert.equal(r.kind, "card");
  if (r.kind === "card") {
    assert.equal(r.action, "cancel");
    assert.equal(r.amount, 150000);
    assert.equal(r.merchant, "주식회사가나다라");
  }
});

test("현대카드: 모양이 다르면 실패(확인 필요)", () => {
  const r = parseNotification("hyundai_sms", { title: null, body: "[Web발신] 현대카드 이벤트 안내", receivedAt: at("2026-12-19T10:00:00") });
  assert.equal(r.kind, "failed");
});

// ── 현대카드 앱 알림 (PRD 5.1 앱 알림, 실기기 모양) ──
test("현대카드 앱 알림 승인 (실기기 모양: 제목 '현대카드', 본문 3줄)", () => {
  const r = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍*동 님, 현대 모빌리티 승인 3,000원 일시불, 12/19 15:59\n가나다약국\n누적100,000원",
    receivedAt: at("2026-12-19T15:59:20"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "hyundai", action: "approve", amount: 3000, date: "2026-12-19", time: "15:59",
    merchant: "가나다약국", installmentMonths: null, cardName: "모빌리티",
  });
});

test("현대카드 앱 알림 (실기기 원문: MacroDroid {not_text_big}, 줄 끝에 공백)", () => {
  const r = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍길동 님, 현대 모빌리티 승인취소 2,000원 일시불, 12/19 16:38 \n가나다약국 \n누적100,000원",
    receivedAt: at("2026-12-19T16:38:33"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "hyundai", action: "cancel", amount: 2000, date: "2026-12-19", time: "16:38",
    merchant: "가나다약국", installmentMonths: null, cardName: "모빌리티",
  });
});

test("현대카드 앱 알림: 오전 시각은 한 자리로 온다 (실기기 2026-12-20 '12/20 9:53')", () => {
  const r = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍길동 님, 현대 모빌리티 승인 800원 일시불, 12/20 9:53 \n가나다베이커리 \n누적100,000원",
    receivedAt: at("2026-12-20T09:53:43"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "hyundai", action: "approve", amount: 800, date: "2026-12-20", time: "09:53",
    merchant: "가나다베이커리", installmentMonths: null, cardName: "모빌리티",
  });
});

test("현대카드 앱 알림 취소 ('승인취소'), 할부 개월", () => {
  const r = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍*동 님, 현대 모빌리티 승인취소 120,000원 3개월, 12/19 16:00\n주식회사가나다라(\n누적97,000원",
    receivedAt: at("2026-12-19T16:00:10"),
  });
  assert.equal(r.kind, "card");
  if (r.kind === "card") {
    assert.equal(r.action, "cancel");
    assert.equal(r.amount, 120000);
    assert.equal(r.installmentMonths, 3);
    assert.equal(r.merchant, "주식회사가나다라");
  }
});

test("현대카드 앱 알림: 접힌 모양(가맹점 없음)이나 다른 알림은 실패(확인 필요)", () => {
  const folded = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍*동 님, 현대 모빌리티 승인 3,000원 일시불, 12/19 15:59",
    receivedAt: at("2026-12-19T15:59:20"),
  });
  assert.equal(folded.kind, "failed");
  const other = parseNotification("hyundai_push", { title: "현대카드", body: "이번 달 혜택을 확인하세요", receivedAt: at("2026-12-19T10:00:00") });
  assert.equal(other.kind, "failed");
});

test("날짜 경계: 1월 1일 00시 05분에 받은 12/31 23:58 현대카드 앱 알림은 전년도 12/31", () => {
  const r = parseNotification("hyundai_push", {
    title: "현대카드",
    body: "홍*동 님, 현대 모빌리티 승인 5,000원 일시불, 12/31 23:58\n가나다편의점\n누적5,000원",
    receivedAt: at("2027-01-01T00:05:00"),
  });
  assert.equal(r.kind === "card" && r.date, "2026-12-31");
});

// ── 삼성카드 카톡 (PRD 5.2) ──
test("삼성카드 승인 (PRD 예시)", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "삼성1234승인 홍*동 / 214,000원 일시불 / 12/03 10:27 (주)대한항공 / 누적729,000원",
    receivedAt: at("2026-12-03T10:27:40"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "samsung", action: "approve", amount: 214000, date: "2026-12-03", time: "10:27",
    merchant: "(주)대한항공", installmentMonths: null,
  });
});

test("삼성카드 승인 (실기기 모양: 제목 '삼성카드', 본문 줄바꿈)", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "삼성1234승인 홍*동\n23,400원 일시불\n12/14 16:03 쿠팡\n누적512,300원",
    receivedAt: at("2026-12-14T16:03:20"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "samsung", action: "approve", amount: 23400, date: "2026-12-14", time: "16:03",
    merchant: "쿠팡", installmentMonths: null,
  });
});

test("삼성카드 취소 (PRD 예시): 시각 없음, 마이너스 금액은 양수로", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "[삼성카드]1234취소 / 11/29 쿠팡 / -4,090원",
    receivedAt: at("2026-12-01T09:00:00"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "samsung", action: "cancel", amount: 4090, date: "2026-11-29", time: null,
    merchant: "쿠팡", installmentMonths: null,
  });
});

test("삼성카드 취소 (실기기 모양: 승인과 같은 모양, 금액 앞 '-', 시각 있음)", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "삼성1234취소 홍*동\n-23,400원 일시불\n12/19 15:45 쿠팡\n누적488,900원",
    receivedAt: at("2026-12-19T15:45:37"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "samsung", action: "cancel", amount: 23400, date: "2026-12-19", time: "15:45",
    merchant: "쿠팡", installmentMonths: null,
  });
});

test("삼성카드 취소: 1월에 받은 12/30 취소는 전년도", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "[삼성카드]1234취소\n12/30 쿠팡\n-4,090원",
    receivedAt: at("2027-01-02T09:00:00"),
  });
  assert.equal(r.kind === "card" && r.date, "2026-12-30");
});

test("삼성카드 온누리상품권 사용 (PRD 예시)", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "[삼성카드]32,000원 승인(온누리상품권 32,000원 사용) / *결제대금에 미포함",
    receivedAt: at("2026-12-10T12:00:00"),
  });
  assert.deepEqual(r, { kind: "onnuri", issuer: "samsung", amount: 32000 });
});

test("삼성카드 결제금액 안내: PRD 모양과 실기기 모양 모두 무시됨", () => {
  for (const body of [
    "[삼성카드]12/13결제금액 455,000원 (12/14출금 12/04기준) / 링크",
    "[삼성카드]홍*동님 12월 결제금액 455,000원\n12/14출금완료\nhttp://example.com/x",
  ]) {
    const r = parseNotification("samsung_kakao", { title: "삼성카드", body, receivedAt: at("2026-12-14T11:42:00") });
    assert.deepEqual(r, { kind: "ignored", reason: "결제금액 안내" });
  }
});

test("삼성카드 광고·결제일 안내: 무시됨 (확인 필요로 보내지 않음)", () => {
  for (const body of [
    "배스킨라빈스 2,000원 할인 받으세요.\n■ 행사내용\n18,500원 이상 결제 시 2,000원 쿠폰",
    "[삼성카드] 결제일 안내\n홍*동 회원님, 삼성카드를 이용해 주셔서 감사드려요.\n오늘은 회원님의 결제일이에요.",
  ]) {
    const r = parseNotification("samsung_kakao", { title: "삼성카드", body, receivedAt: at("2026-12-18T10:00:00") });
    assert.equal(r.kind, "ignored");
  }
});

test("삼성카드: '승인'과 금액이 있는데 모양이 다르면 실패(확인 필요)", () => {
  const r = parseNotification("samsung_kakao", {
    title: "삼성카드",
    body: "삼성카드 해외승인 USD 12.00 (15,800원) 12/18",
    receivedAt: at("2026-12-18T10:00:00"),
  });
  assert.equal(r.kind, "failed");
});

// ── 우리카드 푸시 (PRD 5.3) ──
test("우리카드 승인 (PRD 예시): 가맹점은 찍힌 그대로 (쿠팡(쿠페이))", () => {
  const r = parseNotification("woori_push", {
    title: "우리카드",
    body: "[일시불.승인(1234)]12/17 22:54 / 32,000원 / 누적:136,000원 / 쿠팡(쿠페이)",
    receivedAt: at("2026-12-17T22:54:10"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "woori", action: "approve", amount: 32000, date: "2026-12-17", time: "22:54",
    merchant: "쿠팡(쿠페이)", installmentMonths: null,
  });
});

test("우리카드 취소 (PRD 예시), 머리글이 제목으로 와도 읽는다", () => {
  const r = parseNotification("woori_push", {
    title: "[일시불.취소(1234)]12/17 22:57",
    body: "13,900원\n누적:136,000원\n쿠팡(쿠페이)",
    receivedAt: at("2026-12-17T22:57:30"),
  });
  assert.equal(r.kind === "card" && r.action, "cancel");
  assert.equal(r.kind === "card" && r.amount, 13900);
  assert.equal(r.kind === "card" && r.merchant, "쿠팡(쿠페이)");
});

test("우리카드 승인 (실기기 모양: 제목 '승인내역', 금액과 누적이 한 줄)", () => {
  const r = parseNotification("woori_push", {
    title: "승인내역",
    body: "[일시불.승인(1234)]12/19 15:54\n12,300원 / 누적:245,600원\n네이버파이낸셜",
    receivedAt: at("2026-12-19T15:54:19"),
  });
  assert.deepEqual(r, {
    kind: "card", issuer: "woori", action: "approve", amount: 12300, date: "2026-12-19", time: "15:54",
    merchant: "네이버파이낸셜", installmentMonths: null,
  });
});

test("날짜 경계: 밤 23시 50분 우리카드 승인은 그날 날짜", () => {
  const r = parseNotification("woori_push", {
    title: "우리카드",
    body: "[일시불.승인(1234)]12/31 23:50 / 10,000원 / 누적:10,000원 / 편의점",
    receivedAt: at("2026-12-31T23:50:20"),
  });
  assert.equal(r.kind === "card" && r.date, "2026-12-31");
});

// ── 카카오뱅크 푸시 (PRD 5.4) ──
test("카카오뱅크 입금 (PRD 예시): 받은 날짜·시각, 잔액은 버림", () => {
  const r = parseNotification("kakaobank_push", {
    title: "입금 10,000원",
    body: "보낸사람 → 입출금통장(1111)  잔액 1,000,000원",
    receivedAt: at("2026-12-19T14:22:33"),
  });
  assert.deepEqual(r, {
    kind: "bank", bank: "kakaobank", direction: "in", amount: 10000, date: "2026-12-19", time: "14:22",
    counterparty: "보낸사람", accountAlias: "입출금통장", accountLast4: "1111",
  });
});

test("카카오뱅크 출금 (PRD 예시): 받는 곳", () => {
  const r = parseNotification("kakaobank_push", {
    title: "출금 10,000원",
    body: "입출금통장(2222) → 받는곳  잔액 188,000원",
    receivedAt: at("2026-12-19T14:22:33"),
  });
  assert.equal(r.kind === "bank" && r.direction, "out");
  assert.equal(r.kind === "bank" && r.counterparty, "받는곳");
  assert.equal(r.kind === "bank" && r.accountLast4, "2222");
  assert.ok(!JSON.stringify(r).includes("188,000"));
});

test("날짜 경계: 카카오뱅크 23시 59분(한국) 알림은 그날, 서버 UTC 날짜를 쓰지 않음", () => {
  const r = parseNotification("kakaobank_push", {
    title: "출금 1원",
    body: "입출금통장(2222) → 홍*동  잔액 1원",
    receivedAt: at("2026-12-31T23:59:00"),
  });
  assert.equal(r.kind === "bank" && r.date, "2026-12-31");
});

test("카카오뱅크: 제목이 비었거나 매직 텍스트 이름 그대로면 실패", () => {
  for (const title of [null, "", "[notification_title]"]) {
    const r = parseNotification("kakaobank_push", { title, body: "입출금통장(2222) → 받는곳  잔액 1원", receivedAt: at("2026-12-19T14:22:33") });
    assert.equal(r.kind, "failed");
  }
});

test("출처 모름은 실패", () => {
  assert.equal(parseNotification("unknown", { title: "x", body: "y", receivedAt: new Date() }).kind, "failed");
});

test("해석기가 아직 없는 새 카드(예: hana_sms)는 실패(확인 필요)로, 오류 없이", () => {
  const r = parseNotification("hana_sms", { title: null, body: "[Web발신] 하나 승인 1,000원", receivedAt: at("2026-12-19T10:00:00") });
  assert.deepEqual(r, { kind: "failed", reason: "이 출처의 해석기가 아직 없음" });
  assert.equal(parseNotification("toString", { title: null, body: "x", receivedAt: at("2026-12-19T10:00:00") }).kind, "failed");
});
