/**
 * 달력 (PRD 8.7) — 계산만 하는 순수 함수.
 * 주는 월요일 시작. 날짜 칸 색은 '그 날짜가 속한 달의 하루 예산' 대비 비율.
 */

import { type IncomeForBudget, dailyBudget, monthlyBudget } from "./budget.ts";
import { type YM, type YMD, addDays, addMonths, daysInMonth, monthOf, prevMonth, weekStart } from "./kst.ts";

export type CalendarDay = {
  date: YMD;
  inMonth: boolean; // 보고 있는 달의 날짜인지 (앞뒤 달 날짜는 흐리게)
  spent: number;
  daily: number; // 그 날짜 달의 하루 예산 (소수 포함)
  level: 0 | 1 | 2 | 3 | 4; // 색 진하기
};

export type CalendarWeek = { days: CalendarDay[]; spent: number; budget: number };

export type CalendarMonth = {
  month: YM;
  weeks: CalendarWeek[];
  monthSpent: number; // 그 달 1일~말일 지출 합계
  monthBudget: number;
};

/** "2027-01" 형식이고 있는 달인지 */
export function isValidYm(input: unknown): input is YM {
  if (typeof input !== "string" || !/^\d{4}-\d{2}$/.test(input)) return false;
  try {
    addMonths(input, 0);
    return true;
  } catch {
    return false;
  }
}

/** 달력에 보이는 날짜 범위 (첫 주 월요일 ~ 마지막 주 일요일) */
export function calendarRange(month: YM): { from: YMD; to: YMD } {
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  return { from: weekStart(first), to: addDays(weekStart(last), 6) };
}

/** 그 범위의 예산 계산에 필요한 급여를 읽기 시작할 날 */
export function calendarIncomeFrom(month: YM): YMD {
  return `${prevMonth(monthOf(calendarRange(month).from))}-01`;
}

/**
 * 하루 지출 ÷ 하루 예산 → 색 단계.
 * 0: 지출 없음, 1: 절반 미만, 2: 예산 안, 3: 1.5배 미만, 4: 1.5배 이상.
 * 하루 예산이 0원이면 경고를 띄우지 않으려고 1단계로만 표시한다(PRD 8.5).
 */
export function spendLevel(spent: number, daily: number): CalendarDay["level"] {
  if (spent <= 0) return 0;
  if (daily <= 0) return 1;
  const r = spent / daily;
  if (r < 0.5) return 1;
  if (r <= 1) return 2;
  if (r < 1.5) return 3;
  return 4;
}

export function buildCalendar(
  month: YM,
  incomes: IncomeForBudget[],
  expenses: { amount: number; date: YMD }[],
  monthlySaving: number,
): CalendarMonth {
  const { from, to } = calendarRange(month);
  const byDate = new Map<YMD, number>();
  for (const e of expenses) byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.amount);

  const budgetCache = new Map<YM, number>();
  const budgetOf = (m: YM) => {
    if (!budgetCache.has(m)) budgetCache.set(m, monthlyBudget(m, incomes, monthlySaving));
    return budgetCache.get(m)!;
  };

  const weeks: CalendarWeek[] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) {
    const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(start, i);
      const m = monthOf(date);
      const daily = dailyBudget(m, budgetOf(m));
      const spent = byDate.get(date) ?? 0;
      return { date, inMonth: m === month, spent, daily, level: spendLevel(spent, daily) };
    });
    weeks.push({
      days,
      spent: days.reduce((s, d) => s + d.spent, 0),
      budget: days.reduce((s, d) => s + d.daily, 0),
    });
  }

  return {
    month,
    weeks,
    monthSpent: [...byDate.entries()].filter(([d]) => monthOf(d) === month).reduce((s, [, a]) => s + a, 0),
    monthBudget: budgetOf(month),
  };
}
