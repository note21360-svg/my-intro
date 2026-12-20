// 예산·날짜 규칙 자동 테스트. 실행: npm test
// PRD 13장 수용 기준과 CLAUDE.md의 날짜 경계(월말, 월요일, 달이 바뀌는 주, 밤 23시대)를 검사한다.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addDays,
  daysInMonth,
  elapsedDaysInMonth,
  isoWeekday,
  prevMonth,
  toKstDate,
  weekDates,
  weekStart,
  relativeDayLabel,
} from "./kst.ts";
import { formatWon } from "./money.ts";
import {
  type IncomeForBudget,
  attributionMonth,
  dailyBudget,
  expectedSpendToDate,
  monthlyBudget,
  shouldAskPrevMonth,
  weeklyBudget,
} from "./budget.ts";

const income = (
  amount: number,
  depositDate: string,
  countAsPrevMonth = false,
  countedMember = true,
  isSalary = true,
): IncomeForBudget => ({ amount, depositDate, countAsPrevMonth, countedMember, isSalary });

// ── PRD 13장 수용 기준 ─────────────────────────────

test("수용기준: 12월 귀속 수입 450만 원 → 1월 예산 300만 원, 하루 96,774원, 7일 주 예산 677,419원", () => {
  const incomes = [income(4_500_000, "2026-12-24")];
  const jan = monthlyBudget("2027-01", incomes);
  assert.equal(jan, 3_000_000);
  assert.equal(formatWon(dailyBudget("2027-01", jan)), "96,774원");
  // 2027-01-11(월)~17(일): 7일 모두 1월
  const week = weeklyBudget("2027-01-13", (m) => monthlyBudget(m, incomes));
  assert.equal(formatWon(week), "677,419원");
});

test("수용기준: 1월 3일 월급 50만 원에 '전달 수입' 스위치를 켜면 1월 예산이 즉시 50만 원 늘어난다", () => {
  const base = [income(4_500_000, "2026-12-24")];
  const before = monthlyBudget("2027-01", [...base, income(500_000, "2027-01-03", false)]);
  const after = monthlyBudget("2027-01", [...base, income(500_000, "2027-01-03", true)]);
  assert.equal(before, 3_000_000);
  assert.equal(after, 3_500_000);
});

test("수용기준: 전달 수입 120만 원이면 월 예산 0원 (마이너스 아님)", () => {
  assert.equal(monthlyBudget("2027-01", [income(1_200_000, "2026-12-10")]), 0);
});

test("수용기준: 2027-03-29(월)~04-04(일) 주 예산 = 3월 하루 예산 × 3 + 4월 하루 예산 × 4", () => {
  const incomes = [income(4_600_000, "2027-02-25"), income(4_000_000, "2027-03-25")];
  const march = monthlyBudget("2027-03", incomes); // 3,100,000
  const april = monthlyBudget("2027-04", incomes); // 2,500,000
  assert.equal(march, 3_100_000);
  assert.equal(april, 2_500_000);
  const expected = (march / 31) * 3 + (april / 30) * 4;
  const week = weeklyBudget("2027-04-01", (m) => monthlyBudget(m, incomes));
  assert.ok(Math.abs(week - expected) < 1e-6);
  assert.equal(formatWon(week), "633,333원"); // 300,000 + 333,333.3
});

test("수용기준: 밤 23시 50분(한국 시간) 결제는 그날 날짜로 잡힌다", () => {
  // 한국 2027-01-31 23:50 = UTC 2027-01-31 14:50
  assert.equal(toKstDate(new Date("2027-01-31T14:50:00Z")), "2027-01-31");
  // 서버(UTC) 기준이면 전날이 되는 한국 오전 0시 10분도 한국 날짜로
  assert.equal(toKstDate(new Date("2027-01-31T15:10:00Z")), "2027-02-01");
});

// ── 수입 귀속월 ───────────────────────────────────

test("귀속월: 기본은 입금된 달, 스위치를 켜면 전월 (1월 → 전년 12월)", () => {
  assert.equal(attributionMonth("2027-01-03", false), "2027-01");
  assert.equal(attributionMonth("2027-01-03", true), "2026-12");
});

test("귀속월: 1~5일 입금에만 '전달 수입인가요?' 안내", () => {
  assert.equal(shouldAskPrevMonth("2027-02-01"), true);
  assert.equal(shouldAskPrevMonth("2027-02-05"), true);
  assert.equal(shouldAskPrevMonth("2027-02-06"), false);
});

test("수입 집계 대상이 아닌 구성원의 수입은 예산에 넣지 않는다", () => {
  const incomes = [income(4_500_000, "2026-12-24"), income(1_000_000, "2026-12-24", false, false)];
  assert.equal(monthlyBudget("2027-01", incomes), 3_000_000);
});

// ── 날짜 경계 ─────────────────────────────────────

test("월말: 월 일수와 윤년", () => {
  assert.equal(daysInMonth("2027-01"), 31);
  assert.equal(daysInMonth("2027-02"), 28);
  assert.equal(daysInMonth("2028-02"), 29);
  assert.equal(daysInMonth("2027-04"), 30);
  assert.equal(addDays("2027-01-31", 1), "2027-02-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(prevMonth("2027-01"), "2026-12");
});

test("월요일: 주는 월요일에 시작하고 일요일에 끝난다", () => {
  assert.equal(isoWeekday("2027-03-29"), 1); // 월
  assert.equal(isoWeekday("2027-04-04"), 7); // 일
  assert.equal(weekStart("2027-03-29"), "2027-03-29"); // 월요일 자신
  assert.equal(weekStart("2027-04-04"), "2027-03-29"); // 일요일 → 그 주 월요일
  assert.deepEqual(weekDates("2027-04-01"), [
    "2027-03-29", "2027-03-30", "2027-03-31",
    "2027-04-01", "2027-04-02", "2027-04-03", "2027-04-04",
  ]);
});

test("달이 바뀌는 주: 해가 바뀌는 주(2026-12-28 월 ~ 2027-01-03 일)", () => {
  const incomes = [income(3_100_000 + 1_500_000, "2026-11-25"), income(4_500_000, "2026-12-24")];
  const dec = monthlyBudget("2026-12", incomes); // 3,100,000 → 하루 100,000
  const jan = monthlyBudget("2027-01", incomes); // 3,000,000
  const week = weeklyBudget("2027-01-01", (m) => monthlyBudget(m, incomes));
  assert.ok(Math.abs(week - ((dec / 31) * 4 + (jan / 31) * 3)) < 1e-6);
});

test("오늘까지 적정 사용액: 하루 예산 × 경과 일수(오늘 포함)", () => {
  assert.equal(elapsedDaysInMonth("2027-01", "2027-01-10"), 10);
  assert.equal(elapsedDaysInMonth("2027-01", "2027-02-03"), 31);
  assert.equal(elapsedDaysInMonth("2027-02", "2027-01-31"), 0);
  assert.equal(formatWon(expectedSpendToDate("2027-01", 3_000_000, "2027-01-10")), "967,742원");
});

test("금액 표시: 천 단위 쉼표, 표시할 때만 반올림", () => {
  assert.equal(formatWon(1153300), "1,153,300원");
  assert.equal(formatWon(0), "0원");
  assert.equal(formatWon(677419.35), "677,419원");
});

test("급여가 아닌 입금은 수입으로 세지 않는다", () => {
  const incomes = [
    income(4_500_000, "2026-12-24"),
    income(300_000, "2026-12-10", false, true, false), // 급여 아님
  ];
  assert.equal(monthlyBudget("2027-01", incomes), 3_000_000);
});

test("날짜 머리줄: 오늘 / 어제 / 달·해가 바뀌는 어제", () => {
  assert.equal(relativeDayLabel("2026-12-20", "2026-12-20"), "오늘");
  assert.equal(relativeDayLabel("2026-12-19", "2026-12-20"), "어제");
  assert.equal(relativeDayLabel("2026-12-18", "2026-12-20"), "12/18 (금)");
  assert.equal(relativeDayLabel("2026-12-31", "2027-01-01"), "어제");
  assert.equal(relativeDayLabel("2027-01-31", "2027-02-01"), "어제");
});
