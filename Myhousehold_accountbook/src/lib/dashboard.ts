/**
 * 대시보드 숫자 (PRD 8.6) — 계산만 하는 순수 함수.
 * 날짜는 모두 한국 날짜(YYYY-MM-DD) 문자열이다.
 */

import {
  type IncomeForBudget,
  dailyBudget,
  expectedSpendToDate,
  incomeAttributedTo,
  monthlyBudget,
  weeklyBudget,
} from "./budget.ts";
import { type YM, type YMD, addDays, monthOf, prevMonth, weekStart } from "./kst.ts";

/** 대시보드에 쓰는 지출 1건 */
export type ExpenseForDashboard = {
  amount: number;
  date: YMD;
  group: string | null; // 대분류 이름 (없으면 미분류)
  groupOrder: number; // 대분류 순서
  groupColor?: number | null; // 대분류 고정 색 번호 (없으면 회색)
};

export type Dashboard = {
  month: YM;
  prevMonthIncome: number; // 전달 수입 (귀속월이 전달인 본인 급여)
  monthBudget: number; // 이번 달 예산
  monthSpent: number; // 1일 ~ 오늘 지출
  balance: number; // 예산 − 지출
  usageRate: number | null; // 지출 ÷ 예산 (예산 0이면 null)
  dailyBudget: number; // 하루 예산 (소수 포함)
  expectedToDate: number; // 오늘까지 적정 사용액 (소수 포함)
  today: { spent: number; budget: number }; // 오늘 지출, 오늘 예산(= 하루 예산)
  week: { start: YMD; end: YMD; budget: number; spent: number; left: number };
  signals: { today: Signal; week: Signal; month: Signal };
  byGroup: { name: string; amount: number; colorIndex: number | null }[]; // 이번 달 대분류별 (큰 순)
};

/** 신호등: 기준 이하면 초록, 넘으면 빨강. 기준이 0원이면(예산 없음) 띄우지 않는다 (PRD 8.5: 경고 없음). */
export type Signal = "green" | "red" | null;
export function signalOf(spent: number, limit: number): Signal {
  if (!(limit > 0)) return null;
  return spent <= limit ? "green" : "red";
}

/** 데이터를 가져올 날짜 범위. 주가 전달에 걸치면 그 달의 예산에 필요한 수입까지 포함한다. */
export function dashboardRange(today: YMD): { incomeFrom: YMD; expenseFrom: YMD } {
  const monthStart = `${monthOf(today)}-01`;
  const ws = weekStart(today);
  const earliestMonth = monthOf(ws < monthStart ? ws : monthStart);
  return {
    // 그 달 예산은 '전달 귀속 급여'로 정해진다. 전달 귀속분은 전달 또는 그 달 입금(스위치)이다.
    incomeFrom: `${prevMonth(earliestMonth)}-01`,
    expenseFrom: ws < monthStart ? ws : monthStart,
  };
}

export function computeDashboard(
  today: YMD,
  incomes: IncomeForBudget[],
  expenses: ExpenseForDashboard[],
  monthlySaving: number,
): Dashboard {
  const month = monthOf(today);
  const budgetOf = (m: YM) => monthlyBudget(m, incomes, monthlySaving);
  const monthBudget = budgetOf(month);

  const inMonth = expenses.filter((e) => monthOf(e.date) === month && e.date <= today);
  const monthSpent = inMonth.reduce((s, e) => s + e.amount, 0);

  const ws = weekStart(today);
  const we = addDays(ws, 6);
  const weekSpent = expenses.filter((e) => e.date >= ws && e.date <= today).reduce((s, e) => s + e.amount, 0);
  const weekBudget = weeklyBudget(today, budgetOf);

  const todaySpent = expenses.filter((e) => e.date === today).reduce((s, e) => s + e.amount, 0);
  const todayBudget = dailyBudget(month, monthBudget);
  const expectedToDate = expectedSpendToDate(month, monthBudget, today);

  const groups = new Map<string, { amount: number; order: number; color: number | null }>();
  for (const e of inMonth) {
    const name = e.group ?? "미분류";
    const g = groups.get(name) ?? { amount: 0, order: e.group ? e.groupOrder : 1e9, color: e.group ? (e.groupColor ?? null) : null };
    g.amount += e.amount;
    groups.set(name, g);
  }

  return {
    month,
    prevMonthIncome: incomeAttributedTo(prevMonth(month), incomes),
    monthBudget,
    monthSpent,
    balance: monthBudget - monthSpent,
    usageRate: monthBudget > 0 ? monthSpent / monthBudget : null,
    dailyBudget: todayBudget,
    expectedToDate,
    today: { spent: todaySpent, budget: todayBudget },
    week: { start: ws, end: we, budget: weekBudget, spent: weekSpent, left: weekBudget - weekSpent },
    signals: {
      today: signalOf(todaySpent, todayBudget),
      week: signalOf(weekSpent, weekBudget),
      // 이번 달은 '오늘까지 적정 사용액'과 비교한다
      month: monthBudget > 0 ? signalOf(monthSpent, expectedToDate) : null,
    },
    byGroup: [...groups.entries()]
      .sort((a, b) => b[1].amount - a[1].amount || a[1].order - b[1].order)
      .map(([name, g]) => ({ name, amount: g.amount, colorIndex: g.color })),
  };
}

/** 도넛 차트 조각: 대분류마다 고정 색(colorIndex), 큰 순서로 이어 붙인다. */
export type DonutSlice = { name: string; amount: number; colorIndex: number | null; start: number; share: number };
export function donutSlices(byGroup: { name: string; amount: number; colorIndex: number | null }[]): DonutSlice[] {
  const total = byGroup.reduce((s, g) => s + Math.max(0, g.amount), 0);
  if (total <= 0) return [];
  let start = 0;
  return byGroup
    .filter((g) => g.amount > 0)
    .map((g) => {
      const share = g.amount / total;
      const slice = { ...g, start, share };
      start += share;
      return slice;
    });
}

/**
 * 아주 작은 조각(tinyShare 미만)은 선 대신 오른쪽 아래 '작은 항목' 상자에 모은다.
 * rotation: 작은 조각 묶음의 가운데가 4~5시 방향(상자 쪽)을 향하도록 도넛을 돌리는 양 (한 바퀴 = 1).
 */
export function donutTiny(slices: DonutSlice[], tinyShare: number): { tiny: DonutSlice[]; rotation: number } {
  const tiny = slices.filter((s) => s.share < tinyShare);
  if (tiny.length === 0 || tiny.length === slices.length) return { tiny: [], rotation: 0 };
  const first = Math.min(...tiny.map((t) => t.start));
  const last = Math.max(...tiny.map((t) => t.start + t.share));
  return { tiny: [...tiny].sort((a, b) => b.amount - a.amount), rotation: TINY_DIRECTION - (first + last) / 2 };
}
const TINY_DIRECTION = 0.37; // 12시에서 시계 방향으로 0.37바퀴 ≈ 4시 반

/** 도넛 바깥 글자 자리 (B안: 조각에서 선을 빼서 바깥에 이름 + 금액). minShare 미만은 생략(작은 항목 상자에 있음). */
export type DonutLabel = {
  name: string;
  amount: number;
  side: "left" | "right";
  edge: [number, number]; // 조각 바깥 가장자리
  elbow: [number, number]; // 꺾이는 점
  end: [number, number]; // 선 끝 (글자 시작)
};
export function donutLabels(
  slices: DonutSlice[],
  g: {
    cx: number; cy: number; outer: number; gapY: number; minShare: number; top: number; bottom: number;
    bottomRight?: number; // 오른쪽 글자의 아래 끝 (작은 항목 상자 위)
    rotation?: number; // donutTiny가 준 회전
  },
): DonutLabel[] {
  const rot = g.rotation ?? 0;
  const raw = slices
    .filter((s) => s.share >= g.minShare)
    .map((s) => {
      const ang = (s.start + s.share / 2 + rot) * 2 * Math.PI - Math.PI / 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      return {
        name: s.name,
        amount: s.amount,
        side: (cos >= 0 ? "right" : "left") as "left" | "right",
        edge: [g.cx + (g.outer + 2) * cos, g.cy + (g.outer + 2) * sin] as [number, number],
        y: g.cy + (g.outer + 14) * sin,
        x: g.cx + (g.outer + 14) * cos,
      };
    });
  // 같은 쪽에서 글자가 겹치지 않게 위에서부터 gapY만큼 띄운다
  for (const side of ["left", "right"] as const) {
    const list = raw.filter((l) => l.side === side).sort((a, b) => a.y - b.y);
    for (let i = 0; i < list.length; i++) {
      const min = i === 0 ? g.top : list[i - 1].y + g.gapY;
      list[i].y = Math.max(list[i].y, min);
    }
    // 아래로 넘치면 아래에서부터 다시 위로 밀어 올린다
    for (let i = list.length - 1; i >= 0; i--) {
      const max = i === list.length - 1 ? (side === "right" ? (g.bottomRight ?? g.bottom) : g.bottom) : list[i + 1].y - g.gapY;
      list[i].y = Math.min(list[i].y, max);
    }
  }
  return raw.map((l) => {
    const endX = l.side === "right" ? Math.max(l.x, g.cx + g.outer * 0.6) + 10 : Math.min(l.x, g.cx - g.outer * 0.6) - 10;
    return { name: l.name, amount: l.amount, side: l.side, edge: l.edge, elbow: [l.x, l.y], end: [endX, l.y] };
  });
}
