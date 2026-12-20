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
  byGroup: { name: string; amount: number }[]; // 이번 달 대분류별 (큰 순)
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

  const groups = new Map<string, { amount: number; order: number }>();
  for (const e of inMonth) {
    const name = e.group ?? "미분류";
    const g = groups.get(name) ?? { amount: 0, order: e.group ? e.groupOrder : 1e9 };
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
      .map(([name, g]) => ({ name, amount: g.amount })),
  };
}

/** 도넛 차트 조각: 큰 순서 앞 N개는 각자 색, 나머지는 '그 외' 하나로 묶는다(색이 너무 많아지면 구분이 어려워서). */
export type DonutSlice = { name: string; amount: number; colorIndex: number | null; start: number; share: number };
export function donutSlices(byGroup: { name: string; amount: number }[], topN = 5): DonutSlice[] {
  const total = byGroup.reduce((s, g) => s + g.amount, 0);
  if (total <= 0) return [];
  const parts: { name: string; amount: number; colorIndex: number | null }[] = byGroup
    .slice(0, topN)
    .map((g, i) => ({ ...g, colorIndex: i }));
  const restAmount = byGroup.slice(topN).reduce((s, g) => s + g.amount, 0);
  if (restAmount > 0) parts.push({ name: "그 외", amount: restAmount, colorIndex: null });
  let start = 0;
  return parts
    .filter((p) => p.amount > 0)
    .map((p) => {
      const share = p.amount / total;
      const slice = { ...p, start, share };
      start += share;
      return slice;
    });
}
