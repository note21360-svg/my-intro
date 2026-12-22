import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomeForBudget } from "./budget.ts";
import { computeDashboard, dashboardRange, donutLabels, donutSlices, donutTiny, signalOf, type ExpenseForDashboard } from "./dashboard.ts";
import { formatWon } from "./money.ts";

const inc = (amount: number, depositDate: string, countAsPrevMonth = false): IncomeForBudget => ({
  amount, depositDate, countAsPrevMonth, countedMember: true, isSalary: true,
});
const exp = (amount: number, date: string, group: string | null = "식비", groupOrder = 4): ExpenseForDashboard => ({
  amount, date, group, groupOrder,
});
const SAVING = 1_500_000;

test("수용기준: 12월 급여 450만 → 1월 예산 300만, 1월 7일 적정 사용액 677,419원", () => {
  const d = computeDashboard("2027-01-07", [inc(4_500_000, "2026-12-24")], [], SAVING);
  assert.equal(d.prevMonthIncome, 4_500_000);
  assert.equal(d.monthBudget, 3_000_000);
  assert.equal(formatWon(d.dailyBudget), "96,774원");
  assert.equal(formatWon(d.expectedToDate), "677,419원");
  assert.equal(d.usageRate, 0);
});

test("수용기준: 1월 3일 급여 50만에 전달 스위치 → 1월 예산 50만 증가", () => {
  const base = [inc(4_500_000, "2026-12-24")];
  const off = computeDashboard("2027-01-03", [...base, inc(500_000, "2027-01-03")], [], SAVING);
  const on = computeDashboard("2027-01-03", [...base, inc(500_000, "2027-01-03", true)], [], SAVING);
  assert.equal(on.monthBudget - off.monthBudget, 500_000);
});

test("수용기준: 전달 수입 120만 → 예산 0원, 사용률은 표시 안 함(경고 없음)", () => {
  const d = computeDashboard("2027-01-10", [inc(1_200_000, "2026-12-10")], [exp(10_000, "2027-01-02")], SAVING);
  assert.equal(d.monthBudget, 0);
  assert.equal(d.usageRate, null);
  assert.equal(d.balance, -10_000);
});

test("이번 달 지출·잔액·사용률: 1일~오늘만, 미래 날짜와 지난달은 빼고", () => {
  const d = computeDashboard(
    "2027-01-15",
    [inc(4_500_000, "2026-12-24")],
    [exp(100_000, "2027-01-01"), exp(50_000, "2027-01-15"), exp(70_000, "2027-01-16"), exp(9_000, "2026-12-31")],
    SAVING,
  );
  assert.equal(d.monthSpent, 150_000);
  assert.equal(d.balance, 2_850_000);
  assert.equal(d.usageRate, 0.05);
});

test("수용기준(날짜 경계): 달이 바뀌는 주 3/29~4/4 → 3월 하루 예산×3 + 4월 하루 예산×4", () => {
  const incomes = [inc(4_600_000, "2027-02-25"), inc(4_000_000, "2027-03-25")];
  const d = computeDashboard("2027-04-01", incomes, [exp(20_000, "2027-03-30"), exp(5_000, "2027-04-01")], SAVING);
  assert.equal(d.week.start, "2027-03-29");
  assert.equal(d.week.end, "2027-04-04");
  const expected = (3_100_000 / 31) * 3 + (2_500_000 / 30) * 4;
  assert.ok(Math.abs(d.week.budget - expected) < 1e-6);
  assert.equal(d.week.spent, 25_000); // 주 지출은 지난달 날짜도 포함
  assert.equal(d.monthSpent, 5_000); // 이번 달 지출은 4월만
});

test("날짜 경계: 월요일·월말·연말을 넘는 주", () => {
  assert.equal(computeDashboard("2027-02-01", [], [], SAVING).week.start, "2027-02-01"); // 월요일
  assert.equal(computeDashboard("2027-01-31", [], [], SAVING).week.start, "2027-01-25"); // 월말 일요일
  const r = dashboardRange("2027-01-01"); // 금요일, 주가 12/28에 시작
  assert.equal(r.expenseFrom, "2026-12-28");
  assert.equal(r.incomeFrom, "2026-11-01"); // 12월 예산용 11월 급여부터
});

test("대분류별: 큰 순, 같으면 분류 순서, 미분류는 뒤", () => {
  const d = computeDashboard(
    "2027-01-20",
    [],
    [exp(10_000, "2027-01-02", "교통비", 2), exp(30_000, "2027-01-03", "식비", 4), exp(10_000, "2027-01-04", "고정비", 1), exp(10_000, "2027-01-05", null)],
    SAVING,
  );
  assert.deepEqual(d.byGroup.map((g) => g.name), ["식비", "고정비", "교통비", "미분류"]);
});

test("신호등: 기준 이하 초록, 초과 빨강, 기준 0원이면 없음", () => {
  assert.equal(signalOf(38_500, 82_258.06), "green");
  assert.equal(signalOf(82_258, 82_258.06), "green");
  assert.equal(signalOf(100_000, 100_000), "green"); // 딱 같으면 초록
  assert.equal(signalOf(100_001, 100_000), "red");
  assert.equal(signalOf(0, 0), null);
  assert.equal(signalOf(5_000, 0), null);
});

test("오늘 카드: 오늘 지출만 더하고, 오늘 예산은 하루 예산 (밤 23시대 결제도 그날)", () => {
  // 1월 예산 300만 → 하루 96,774.19원
  const d = computeDashboard(
    "2027-01-31",
    [inc(4_500_000, "2026-12-24")],
    [exp(50_000, "2027-01-31"), exp(60_000, "2027-01-31"), exp(9_000, "2027-01-30"), exp(7_000, "2027-02-01")],
    SAVING,
  );
  assert.equal(d.today.spent, 110_000);
  assert.equal(formatWon(d.today.budget), "96,774원");
  assert.equal(d.signals.today, "red");
  assert.equal(d.signals.week, "green"); // 1/25~1/31 주 예산 677,419원
  assert.equal(d.signals.month, "green"); // 월말: 적정 사용액 = 월 예산
});

test("이번 달 신호등: 오늘까지 적정 사용액과 비교, 예산 0원이면 없음", () => {
  const over = computeDashboard("2027-01-02", [inc(4_500_000, "2026-12-24")], [exp(200_000, "2027-01-01")], SAVING);
  assert.equal(over.signals.month, "red"); // 적정 193,548원 초과
  const none = computeDashboard("2027-01-10", [inc(1_200_000, "2026-12-10")], [exp(10_000, "2027-01-02")], SAVING);
  assert.deepEqual(none.signals, { today: null, week: null, month: null });
});

test("도넛: 대분류마다 고정 색 그대로, 순위와 상관없음, 비율 합은 1", () => {
  const g = [60, 50, 40, 30, 20, 10, 5].map((a, i) => ({ name: `분류${i}`, amount: a * 1000, colorIndex: 6 - i }));
  const s = donutSlices(g);
  assert.equal(s.length, 7); // '그 외'로 묶지 않음
  assert.deepEqual(s.map((x) => x.colorIndex), [6, 5, 4, 3, 2, 1, 0]);
  assert.ok(Math.abs(s.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
  assert.ok(Math.abs(s[6].start + s[6].share - 1) < 1e-9);
  assert.deepEqual(donutSlices([]), []);
});

test("대분류별: 색 번호가 따라오고, 미분류는 색 없음(회색)", () => {
  const d = computeDashboard(
    "2027-01-20",
    [],
    [
      { amount: 30_000, date: "2027-01-03", group: "식비", groupOrder: 4, groupColor: 3 },
      { amount: 10_000, date: "2027-01-05", group: null, groupOrder: 1e9, groupColor: null },
    ],
    SAVING,
  );
  assert.deepEqual(d.byGroup, [
    { name: "식비", amount: 30_000, colorIndex: 3 },
    { name: "미분류", amount: 10_000, colorIndex: null },
  ]);
});

test("도넛 바깥 글자: 작은 조각 생략, 같은 쪽 글자는 서로 겹치지 않음", () => {
  const g = { cx: 170, cy: 130, outer: 83, gapY: 26, minShare: 0.06, top: 14, bottom: 250 };
  const amounts = [412, 385, 156, 128, 97, 64, 44, 30].map((a) => a * 1000);
  const s = donutSlices(amounts.map((a, i) => ({ name: `분류${i}`, amount: a, colorIndex: i })));
  const labels = donutLabels(s, g);
  assert.equal(labels.length, 5); // 6% 미만(5%·3%·2%)은 생략
  for (const side of ["left", "right"] as const) {
    const ys = labels.filter((l) => l.side === side).map((l) => l.end[1]).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= g.gapY - 1e-9);
    for (const y of ys) assert.ok(y >= g.top && y <= g.bottom);
  }
  // 비슷한 작은 조각이 몰려 있어도 겹치지 않음
  const crowd = donutSlices([50, 9, 9, 9, 9, 7, 7].map((a, i) => ({ name: `c${i}`, amount: a, colorIndex: i })));
  const cl = donutLabels(crowd, g);
  for (const side of ["left", "right"] as const) {
    const ys = cl.filter((l) => l.side === side).map((l) => l.end[1]).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= g.gapY - 1e-9);
  }
});

test("도넛: 3% 미만은 '작은 항목'으로 모으고, 그 묶음을 4시 반 방향으로 돌린다", () => {
  const s = donutSlices([820, 412, 156, 98, 64, 32, 21, 12, 9].map((a, i) => ({ name: `g${i}`, amount: a * 1000, colorIndex: i })));
  const { tiny, rotation } = donutTiny(s, 0.03);
  assert.deepEqual(tiny.map((t) => t.name), ["g5", "g6", "g7", "g8"]); // 큰 순서
  const first = tiny[tiny.length - 1].start;
  const last = tiny[0].start + tiny[0].share;
  const mid = (Math.min(first, tiny[0].start) + Math.max(last, tiny[3].start + tiny[3].share)) / 2;
  assert.ok(Math.abs(mid + rotation - 0.37) < 1e-9);
  const g = { cx: 170, cy: 135, outer: 83, gapY: 28, minShare: 0.03, top: 18, bottom: 282, bottomRight: 190, rotation };
  const labels = donutLabels(s, g);
  assert.equal(labels.length, 5); // 3% 이상만 선으로
  for (const l of labels.filter((x) => x.side === "right")) assert.ok(l.end[1] <= 190);
  // 작은 조각이 없으면 회전 없음
  assert.deepEqual(donutTiny(donutSlices([{ name: "a", amount: 5, colorIndex: 0 }, { name: "b", amount: 5, colorIndex: 1 }]), 0.03), { tiny: [], rotation: 0 });
});
