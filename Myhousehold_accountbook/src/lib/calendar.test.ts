import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomeForBudget } from "./budget.ts";
import { buildCalendar, calendarIncomeFrom, calendarRange, isValidYm, spendLevel } from "./calendar.ts";
import { formatWonShort } from "./money.ts";

const inc = (amount: number, depositDate: string, countAsPrevMonth = false): IncomeForBudget => ({
  amount, depositDate, countAsPrevMonth, countedMember: true, isSalary: true,
});
const SAVING = 1_500_000;

test("달력 범위: 월요일 시작 ~ 일요일 끝, 앞뒤 달 날짜 포함", () => {
  assert.deepEqual(calendarRange("2027-01"), { from: "2026-12-28", to: "2027-01-31" }); // 1/31 일요일
  assert.deepEqual(calendarRange("2027-02"), { from: "2027-02-01", to: "2027-02-28" }); // 2/1 월요일, 2/28 일요일
  assert.deepEqual(calendarRange("2027-03"), { from: "2027-03-01", to: "2027-04-04" });
  assert.equal(calendarIncomeFrom("2027-01"), "2026-11-01"); // 12/28~31 칸의 12월 예산용 11월 급여
});

test("수용기준(달이 바뀌는 주): 3/29~4/4 주 예산 = 3월 하루×3 + 4월 하루×4, 주 합계는 앞뒤 달 지출 포함", () => {
  const incomes = [inc(4_600_000, "2027-02-25"), inc(4_000_000, "2027-03-25")];
  const cal = buildCalendar("2027-03", incomes, [{ amount: 20_000, date: "2027-03-30" }, { amount: 5_000, date: "2027-04-02" }], SAVING);
  const last = cal.weeks.at(-1)!;
  assert.equal(last.days[0].date, "2027-03-29");
  assert.equal(last.days[6].date, "2027-04-04");
  assert.equal(last.days[6].inMonth, false);
  assert.ok(Math.abs(last.budget - ((3_100_000 / 31) * 3 + (2_500_000 / 30) * 4)) < 1e-6);
  assert.equal(last.spent, 25_000);
  assert.equal(cal.monthSpent, 20_000); // 월 합계는 3월만
  assert.equal(cal.monthBudget, 3_100_000);
});

test("수용기준: 1월 예산 300만 → 하루 96,774원, 7일 주 예산 677,419원", () => {
  const cal = buildCalendar("2027-01", [inc(4_500_000, "2026-12-24")], [], SAVING);
  const week = cal.weeks[1]; // 1/4(월)~1/10(일)
  assert.equal(week.days[0].date, "2027-01-04");
  assert.equal(Math.round(week.days[0].daily), 96_774);
  assert.equal(Math.round(week.budget), 677_419);
});

test("날짜 칸 색 단계: 하루 예산 대비, 예산 0원이면 경고색 없음", () => {
  assert.equal(spendLevel(0, 100), 0);
  assert.equal(spendLevel(40, 100), 1);
  assert.equal(spendLevel(100, 100), 2);
  assert.equal(spendLevel(140, 100), 3);
  assert.equal(spendLevel(150, 100), 4);
  assert.equal(spendLevel(999_999, 0), 1);
});

test("월 형식 검사", () => {
  assert.equal(isValidYm("2027-01"), true);
  assert.equal(isValidYm("2027-13"), false);
  assert.equal(isValidYm("2027-1"), false);
});

test("짧은 금액 표시", () => {
  assert.equal(formatWonShort(800), "800");
  assert.equal(formatWonShort(8_000), "8천");
  assert.equal(formatWonShort(9_500), "9.5천");
  assert.equal(formatWonShort(15_300), "1.5만");
  assert.equal(formatWonShort(150_000), "15만");
  assert.equal(formatWonShort(96_774.19), "9.7만");
  assert.equal(formatWonShort(1_234_567), "123만");
  assert.equal(formatWonShort(0), "0");
});
