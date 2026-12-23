import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomeForBudget } from "./budget.ts";
import { DONUT_GEOM, computeDashboard, dashboardRange, donutLayout, donutSlices, signalOf, type DonutLabel, type ExpenseForDashboard } from "./dashboard.ts";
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

// ── 도넛 바깥 글자 배치: 선 교차·글자 겹침·링 침범이 없는지 여러 금액 조합으로 검사 (재발 방지) ──
type Pt = [number, number];
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segmentsCross(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(q1, q2, p1), d2 = cross(q1, q2, p2), d3 = cross(p1, p2, q1), d4 = cross(p1, p2, q2);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
function distToSegment(c: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + t * dx - c[0], a[1] + t * dy - c[1]);
}
/** 글자 상자(이름 11px + 금액 12px 두 줄, 글자당 약 7.5px) */
function textBox(l: DonutLabel): { x0: number; x1: number; y0: number; y1: number } {
  const w = Math.max(l.name.length * 11, formatWon(l.amount).length * 7.5) + 3;
  const x0 = l.side === "right" ? l.end[0] : l.end[0] - w;
  return { x0, x1: x0 + w, y0: l.end[1] - 12, y1: l.end[1] + 14 };
}
function checkLayout(amounts: number[], label: string) {
  const G = DONUT_GEOM;
  const outer = G.r + G.stroke / 2;
  const s = donutSlices(amounts.map((a, i) => ({ name: `분류${i}`, amount: a, colorIndex: i })));
  const L = donutLayout(s, 0.03);
  const segs = L.labels.map((l) => [[l.edge, l.elbow], [l.elbow, l.end]] as [Pt, Pt][]);
  if (L.box && L.tinyEdge) segs.push([[L.tinyEdge, [L.box.x - 6, L.box.y + 10]]]);
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++)
      for (const [a, b] of segs[i]) for (const [c, d] of segs[j]) assert.ok(!segmentsCross(a, b, c, d), `${label}: 선 ${i}·${j} 엇갈림`);
  for (const l of L.labels) {
    // 꺾인 뒤 글자로 가는 선이 링을 지나가지 않는다
    assert.ok(distToSegment([G.cx, G.cy], l.elbow, l.end) >= outer - 0.5, `${label}: ${l.name} 선이 링 위를 지남`);
    const b = textBox(l);
    assert.ok(b.x0 >= 0 && b.x1 <= G.w && b.y0 >= 0 && b.y1 <= L.height, `${label}: ${l.name} 글자가 차트 밖`);
    // 글자가 링과 겹치지 않는다
    const nx = Math.max(b.x0, Math.min(G.cx, b.x1)), ny = Math.max(b.y0, Math.min(G.cy, b.y1));
    assert.ok(Math.hypot(nx - G.cx, ny - G.cy) >= outer, `${label}: ${l.name} 글자가 링과 겹침`);
    if (L.box) assert.ok(b.y1 <= L.box.y || b.x1 <= L.box.x || b.x0 >= L.box.x + L.box.w, `${label}: ${l.name} 글자가 작은 항목 상자와 겹침`);
  }
  if (L.box && L.tinyEdge) {
    const bx = L.box;
    const nx = Math.max(bx.x, Math.min(G.cx, bx.x + bx.w)), ny = Math.max(bx.y, Math.min(G.cy, bx.y + bx.h));
    assert.ok(Math.hypot(nx - G.cx, ny - G.cy) >= outer, `${label}: 작은 항목 상자가 링과 겹침`);
    assert.ok(bx.y + bx.h <= L.height && bx.x + bx.w <= G.w, `${label}: 작은 항목 상자가 차트 밖`);
    assert.ok(distToSegment([G.cx, G.cy], L.tinyEdge, [bx.x - 6, bx.y + 10]) >= outer - 0.5, `${label}: 상자 선이 링 위를 지남`);
  }
  for (let i = 0; i < L.labels.length; i++)
    for (let j = i + 1; j < L.labels.length; j++) {
      const a = textBox(L.labels[i]), b = textBox(L.labels[j]);
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${label}: 글자 ${i}·${j} 겹침`);
    }
  return L;
}

test("도넛 글자 배치: 실제 화면(12/23)처럼 작은 조각이 몰려도 선이 엇갈리거나 링을 지나지 않음", () => {
  const L = checkLayout([57500, 50070, 49790, 16360, 9500, 7000], "12/23 화면");
  assert.equal(L.labels.length, 6);
  assert.equal(L.tiny.length, 0);
});

test("도넛 글자 배치: 3% 미만은 '작은 항목' 상자로, 상자와 글자가 겹치지 않음", () => {
  const L = checkLayout([820, 412, 156, 98, 64, 32, 21, 12, 9].map((a) => a * 1000), "9개");
  assert.deepEqual(L.tiny.map((t) => t.name), ["분류5", "분류6", "분류7", "분류8"]);
  assert.equal(L.labels.length, 5);
  // 작은 조각이 없으면 상자도 없음
  assert.equal(checkLayout([5, 5], "2개").box, null);
});

test("도넛 글자 배치: 여러 금액 조합 1,000가지에서 교차·겹침 없음", () => {
  checkLayout([100], "1개");
  checkLayout([50, 9, 9, 9, 9, 7, 7], "비슷한 작은 조각");
  checkLayout([12, 11, 10, 10, 9, 9, 9, 8, 8, 7, 7], "11개 고르게");
  checkLayout([90, 2, 2, 2, 2, 2], "큰 것 하나 + 작은 것 다수");
  let seed = 20261223;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 1000; k++) {
    const n = 1 + Math.floor(rnd() * 11);
    const amounts = Array.from({ length: n }, () => Math.round(Math.exp(rnd() * 7) * 1000)).sort((a, b) => b - a);
    checkLayout(amounts, `무작위 ${k} [${amounts.join(",")}]`);
  }
});
