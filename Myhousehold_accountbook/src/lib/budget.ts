/**
 * 예산 규칙 (PRD 8.4, 8.5) — 계산만 하는 순수 함수 모음.
 *
 * - 월 예산 = (귀속월이 전달인 본인 급여 합계) − 월 저축액. 0 이하이면 0.
 * - 수입은 급여만 센다. 급여가 아닌 입금은 수입이 아니다.
 * - 하루 예산 = 월 예산 ÷ 그 달 일수 (소수 그대로 두고, 표시할 때만 반올림).
 * - 주 예산 = 그 주(월~일) 각 날짜의 하루 예산 합. 달이 바뀌는 주는 날짜마다 그 달의 하루 예산.
 */

import {
  type YM,
  type YMD,
  daysInMonth,
  elapsedDaysInMonth,
  monthOf,
  parseYmd,
  prevMonth,
  weekDates,
} from "./kst.ts";

export const DEFAULT_MONTHLY_SAVING = 1_500_000;

/** 수입 1건 중 예산 계산에 필요한 부분. */
export type IncomeForBudget = {
  amount: number; // 원
  depositDate: YMD; // 입금된 날(한국 날짜)
  countAsPrevMonth: boolean; // '전달 수입으로 처리' 스위치
  countedMember: boolean; // 수입 집계 대상 구성원(본인)의 수입인지
  isSalary: boolean; // '급여'로 지정된 입금인지 (급여만 수입으로 센다)
};

/** 수입의 귀속월. 기본은 입금된 달, 스위치를 켜면 그 전달. 자동으로 바꾸지 않는다. */
export function attributionMonth(depositDate: YMD, countAsPrevMonth: boolean): YM {
  const m = monthOf(depositDate);
  return countAsPrevMonth ? prevMonth(m) : m;
}

/** 1~5일 입금이면 "전달 수입인가요?" 안내를 띄운다(안내만, 자동 변경 없음). */
export function shouldAskPrevMonth(depositDate: YMD): boolean {
  return parseYmd(depositDate).day <= 5;
}

/** 어떤 달에 귀속된 본인 급여 합계. */
export function incomeAttributedTo(month: YM, incomes: IncomeForBudget[]): number {
  return incomes
    .filter((i) => i.countedMember && i.isSalary)
    .filter((i) => attributionMonth(i.depositDate, i.countAsPrevMonth) === month)
    .reduce((sum, i) => sum + i.amount, 0);
}

/** 월 예산(원, 정수). */
export function monthlyBudgetFromIncome(prevMonthIncome: number, monthlySaving: number): number {
  return Math.max(0, prevMonthIncome - monthlySaving);
}

/** 어떤 달의 월 예산: 그 달의 '전달'에 귀속된 수입으로 계산한다. */
export function monthlyBudget(
  month: YM,
  incomes: IncomeForBudget[],
  monthlySaving: number = DEFAULT_MONTHLY_SAVING,
): number {
  return monthlyBudgetFromIncome(incomeAttributedTo(prevMonth(month), incomes), monthlySaving);
}

/** 하루 예산(소수 포함). 표시할 때 formatWon으로 반올림한다. */
export function dailyBudget(month: YM, monthBudget: number): number {
  return monthBudget / daysInMonth(month);
}

/** 주 예산(소수 포함). budgetOfMonth는 달마다 월 예산을 돌려주는 함수. */
export function weeklyBudget(anyDateInWeek: YMD, budgetOfMonth: (month: YM) => number): number {
  return weekDates(anyDateInWeek).reduce((sum, d) => {
    const m = monthOf(d);
    return sum + dailyBudget(m, budgetOfMonth(m));
  }, 0);
}

/** 오늘까지 적정 사용액 = 하루 예산 × 이번 달 경과 일수(오늘 포함). */
export function expectedSpendToDate(month: YM, monthBudget: number, today: YMD): number {
  return dailyBudget(month, monthBudget) * elapsedDaysInMonth(month, today);
}
