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
 * 도넛 바깥 글자 배치 (B안: 조각에서 선을 빼서 바깥에 이름 + 금액).
 *
 * 겹침·엇갈림이 생기지 않게 하는 규칙:
 * 1) 조각은 큰 순서로 시계 방향에 놓이므로 작은 조각은 항상 끝에 몰린다. 그 끝이 TAIL_END(≈5시)에 오도록 돌려서,
 *    작은 조각들이 세로 공간이 넉넉한 오른쪽(3~5시)에 모이게 한다.
 * 2) 글자는 양쪽에 세로 한 줄(열)로 세우고, 위아래 순서를 조각 순서와 같게 둔다 → 선끼리 엇갈리지 않는다.
 * 3) 선은 조각 가장자리 → 조각 방향으로 조금 나간 점(elbow) → 글자 열. 글자가 많으면 차트 높이를 늘린다.
 * 4) tinyShare 미만은 선 대신 오른쪽 아래 '작은 항목' 상자에 모은다.
 * dashboard.test.ts가 여러 금액 조합에서 선 교차·글자 겹침·링 침범이 없는지 검사한다.
 */
export type DonutLabel = {
  name: string;
  amount: number;
  side: "left" | "right";
  edge: [number, number]; // 조각 바깥 가장자리
  elbow: [number, number]; // 꺾이는 점
  end: [number, number]; // 선 끝 (글자 시작)
};
export type DonutLayout = {
  rotation: number; // 한 바퀴 = 1. 그릴 때 -90° + rotation×360°
  height: number;
  labels: DonutLabel[];
  tiny: DonutSlice[]; // 큰 순서
  box: { x: number; y: number; w: number; h: number } | null;
  tinyEdge: [number, number] | null; // 작은 묶음에서 상자로 가는 선 시작점
};
export const DONUT_GEOM = { w: 370, cx: 180, cy: 135, r: 70, stroke: 26, gapY: 28, top: 18, minH: 270, colGap: 16 };
export const TINY_BOX = { w: 110, head: 17, row: 14 };
const TAIL_END = 0.42; // 작은 조각 묶음의 끝(시계 방향 0=12시, 0.25=3시, 0.5=6시)

export function donutLayout(slices: DonutSlice[], tinyShare: number): DonutLayout {
  const G = DONUT_GEOM;
  const outer = G.r + G.stroke / 2;
  const allTiny = slices.filter((s) => s.share < tinyShare);
  const useTiny = allTiny.length > 0 && allTiny.length < slices.length;
  const tiny = useTiny ? [...allTiny].sort((a, b) => b.amount - a.amount) : [];
  const rotation = slices.length > 1 ? TAIL_END - 1 : 0;
  const angleOf = (mid: number) => (mid + rotation) * 2 * Math.PI - Math.PI / 2;

  const shown = slices.filter((s) => !useTiny || s.share >= tinyShare);
  const raw = shown.map((s) => {
    const mid = s.start + s.share / 2;
    const a = angleOf(mid);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return {
      name: s.name,
      amount: s.amount,
      side: (cos >= 0 ? "right" : "left") as "left" | "right",
      edge: [G.cx + (outer + 2) * cos, G.cy + (outer + 2) * sin] as [number, number],
      elbow: [G.cx + (outer + 10) * cos, G.cy + (outer + 10) * sin] as [number, number],
      y: G.cy + (outer + 10) * sin,
    };
  });

  // 글자는 위에서부터 겹치지 않게 아래로만 민다 (위로 밀면 선이 엇갈릴 수 있음). 모자라면 차트를 늘린다.
  for (const side of ["left", "right"] as const) {
    const list = raw.filter((l) => l.side === side).sort((a, b) => a.y - b.y); // 화면 높이 순서 = 조각 순서
    for (let i = 0; i < list.length; i++) {
      const min = i === 0 ? G.top : list[i - 1].y + G.gapY;
      list[i].y = Math.max(list[i].y, min);
    }
  }
  const lowest = (side: "left" | "right") => Math.max(0, ...raw.filter((l) => l.side === side).map((l) => l.y));
  const boxH = tiny.length ? TINY_BOX.head + tiny.length * TINY_BOX.row : 0;
  // 작은 항목 상자는 링과 오른쪽 글자 아래에 둔다
  const boxY = tiny.length ? Math.max(G.cy + outer - 20, lowest("right") + 20) : 0;
  const height = Math.max(G.minH, Math.ceil(lowest("left") + 16), Math.ceil(lowest("right") + 16), tiny.length ? Math.ceil(boxY + boxH + 2) : 0);
  const box = tiny.length ? { x: G.w - TINY_BOX.w - 2, y: boxY, w: TINY_BOX.w, h: boxH } : null;

  const colRight = G.cx + outer + G.colGap;
  const colLeft = G.cx - outer - G.colGap;
  const labels: DonutLabel[] = raw.map((l) => {
    const colX = l.side === "right" ? Math.max(colRight, l.elbow[0] + 6) : Math.min(colLeft, l.elbow[0] - 6);
    return { name: l.name, amount: l.amount, side: l.side, edge: l.edge, elbow: l.elbow, end: [colX, l.y] };
  });

  let tinyEdge: [number, number] | null = null;
  if (tiny.length) {
    const first = Math.min(...tiny.map((t) => t.start));
    const last = Math.max(...tiny.map((t) => t.start + t.share));
    const a = angleOf((first + last) / 2);
    tinyEdge = [G.cx + (outer + 2) * Math.cos(a), G.cy + (outer + 2) * Math.sin(a)];
  }
  return { rotation, height, labels, tiny, box, tinyEdge };
}
