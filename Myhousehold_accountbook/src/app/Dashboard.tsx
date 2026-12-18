// 대시보드 (PRD 8.6). 숫자 계산은 lib/dashboard.ts, 여기서는 DB에서 읽어 보여주기만 한다.

import type { IncomeForBudget } from "@/lib/budget";
import { computeDashboard, dashboardRange, type Dashboard, type ExpenseForDashboard } from "@/lib/dashboard";
import { daysInMonth, isoWeekday, monthOf, parseYmd, todayKst, type YMD } from "@/lib/kst";
import { formatWon } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

type TxRow = {
  kind: "expense" | "income" | "excluded";
  status: string;
  amount: number;
  tx_date: YMD;
  member_id: string;
  count_as_prev_month: boolean;
  category: {
    name: string;
    kind: "expense" | "income";
    parent: { name: string; sort_order: number } | null;
  } | null;
};

const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];
const md = (d: YMD) => {
  const { month, day } = parseYmd(d);
  return `${month}/${day}(${WEEKDAY[isoWeekday(d)]})`;
};

/** 막대. value/max 비율, marker는 적정선(0~1) */
function Bar({ ratio, marker, tone = "gray" }: { ratio: number; marker?: number; tone?: "gray" | "red" }) {
  const w = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-gray-100">
      <div className={`h-full rounded-full ${tone === "red" ? "bg-red-500" : "bg-gray-900"}`} style={{ width: `${w}%` }} />
      {marker !== undefined && marker > 0 && marker < 1 && (
        <div className="absolute top-0 h-full w-0.5 bg-amber-500" style={{ left: `${marker * 100}%` }} />
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className={`tabular-nums ${strong ? "text-base font-bold" : "text-sm font-medium"}`}>{value}</dd>
    </div>
  );
}

export async function DashboardSection({ monthlySaving }: { monthlySaving: number }) {
  const today = todayKst();
  const month = monthOf(today);
  const range = dashboardRange(today);
  const from = range.incomeFrom < range.expenseFrom ? range.incomeFrom : range.expenseFrom;
  const to = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

  const supabase = await createClient();
  const pending = (status: string) =>
    supabase.from("transactions").select("id", { count: "exact", head: true }).eq("status", status);

  const [{ data: rows, error }, { data: members }, unclassified, incomePending, needsReview] = await Promise.all([
    supabase
      .from("transactions")
      .select(
        "kind, status, amount, tx_date, member_id, count_as_prev_month, category:category_id(name, kind, parent:parent_id(name, sort_order))",
      )
      .gte("tx_date", from)
      .lte("tx_date", to)
      .returns<TxRow[]>(),
    supabase.from("members").select("id, is_income_counted").returns<{ id: string; is_income_counted: boolean }[]>(),
    pending("unclassified"),
    pending("income_pending"),
    pending("needs_review"),
  ]);

  if (error) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">숫자를 불러오지 못했어요.</p>;
  }

  const counted = new Set((members ?? []).filter((m) => m.is_income_counted).map((m) => m.id));
  const tx = rows ?? [];

  // 수입: 확정된 급여만 (PRD 7장, 8.4)
  const incomes: IncomeForBudget[] = tx
    .filter((t) => t.kind === "income" && t.status === "done")
    .map((t) => ({
      amount: t.amount,
      depositDate: t.tx_date,
      countAsPrevMonth: t.count_as_prev_month,
      countedMember: counted.has(t.member_id),
      isSalary: t.category?.kind === "income" && t.category.name === "급여",
    }));

  // 지출: 취소·제외·확인 필요는 빼고 (PRD 8.6)
  const expenses: ExpenseForDashboard[] = tx
    .filter((t) => t.kind === "expense" && (t.status === "done" || t.status === "unclassified"))
    .map((t) => ({
      amount: t.amount,
      date: t.tx_date,
      group: t.category?.parent?.name ?? null,
      groupOrder: t.category?.parent?.sort_order ?? 1e9,
    }));

  const d = computeDashboard(today, incomes, expenses, monthlySaving);
  const waiting = [
    { label: "미분류", count: unclassified.count ?? 0 },
    { label: "수입 확인", count: incomePending.count ?? 0 },
    { label: "확인 필요", count: needsReview.count ?? 0 },
  ];
  return <DashboardView d={d} today={today} monthlySaving={monthlySaving} waiting={waiting} />;
}

/** 화면 그리기만 한다(미리보기·테스트에서 가짜 숫자로도 쓸 수 있게). */
export function DashboardView({
  d,
  today,
  monthlySaving,
  waiting,
}: {
  d: Dashboard;
  today: YMD;
  monthlySaving: number;
  waiting: { label: string; count: number }[];
}) {
  const { month: m, day } = parseYmd(today);
  const overPace = d.monthSpent > d.expectedToDate;
  const maxGroup = Math.max(1, ...d.byGroup.map((g) => g.amount));

  return (
    <div className="space-y-4">
      {/* 이번 달 */}
      <section className="space-y-4 rounded-2xl border border-gray-200 p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-bold">{m}월</h2>
          <p className="text-xs text-gray-400">
            오늘 {m}/{day}({WEEKDAY[isoWeekday(today)]})
          </p>
        </div>

        <div>
          <p className="text-sm text-gray-500">잔액 (예산 − 지출)</p>
          <p className={`text-3xl font-bold tabular-nums ${d.balance < 0 ? "text-red-600" : ""}`}>{formatWon(d.balance)}</p>
        </div>

        <div className="space-y-1.5">
          <Bar ratio={d.usageRate ?? 0} marker={d.monthBudget > 0 ? d.expectedToDate / d.monthBudget : undefined} tone={d.balance < 0 ? "red" : "gray"} />
          <div className="flex justify-between text-xs text-gray-500">
            <span>예산 사용률 {d.usageRate === null ? "—" : `${Math.round(d.usageRate * 100)}%`}</span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-0.5 bg-amber-500" /> 오늘까지 적정선
            </span>
          </div>
        </div>

        <dl className="space-y-2 border-t border-gray-100 pt-3">
          <Row label="이번 달 예산" value={formatWon(d.monthBudget)} strong />
          <Row label="이번 달 지출" value={formatWon(d.monthSpent)} strong />
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-gray-500">오늘까지 적정 사용액</dt>
            <dd className="text-sm font-medium tabular-nums">
              {formatWon(d.expectedToDate)}
              <span className={`ml-1 text-xs ${overPace ? "text-red-600" : "text-gray-400"}`}>
                ({overPace ? "실제가 많음" : "여유 있음"})
              </span>
            </dd>
          </div>
        </dl>

        <p className="rounded-xl bg-gray-50 p-3 text-xs leading-5 text-gray-500">
          예산 = 전달 수입(급여) <b className="tabular-nums text-gray-700">{formatWon(d.prevMonthIncome)}</b> − 저축{" "}
          <b className="tabular-nums text-gray-700">{formatWon(monthlySaving)}</b>
          {d.monthBudget === 0 && d.prevMonthIncome === 0 && (
            <>
              <br />
              전달 급여를 입력하면 이번 달 예산이 계산돼요.
            </>
          )}
        </p>
      </section>

      {/* 이번 주 */}
      <section className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-bold">이번 주</h2>
          <p className="text-xs text-gray-400">
            {md(d.week.start)} ~ {md(d.week.end)}
          </p>
        </div>
        <Bar ratio={d.week.budget > 0 ? d.week.spent / d.week.budget : 0} tone={d.week.left < 0 ? "red" : "gray"} />
        <dl className="space-y-2">
          <Row label="주 지출 / 주 예산" value={`${formatWon(d.week.spent)} / ${formatWon(d.week.budget)}`} />
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-gray-500">남은 금액</dt>
            <dd className={`text-base font-bold tabular-nums ${d.week.left < 0 ? "text-red-600" : ""}`}>{formatWon(d.week.left)}</dd>
          </div>
        </dl>
      </section>

      {/* 정리 대기 */}
      <section className="rounded-2xl border border-gray-200 p-4">
        <h2 className="text-base font-bold">정리 대기</h2>
        <ul className="mt-3 grid grid-cols-3 gap-2 text-center">
          {waiting.map((w) => (
            <li key={w.label} className="rounded-xl bg-gray-50 py-2">
              <p className="text-xl font-bold tabular-nums">{w.count}</p>
              <p className="text-xs text-gray-500">{w.label}</p>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-gray-400">저녁 정리 화면은 3단계에서 생겨요. 지금은 건수만 보여요.</p>
      </section>

      {/* 대분류별 지출 */}
      <section className="rounded-2xl border border-gray-200 p-4">
        <h2 className="text-base font-bold">{m}월 대분류별 지출</h2>
        {d.byGroup.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">이번 달 지출이 아직 없어요.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {d.byGroup.map((g) => (
              <li key={g.name} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{g.name}</span>
                  <span className="text-sm tabular-nums">
                    {formatWon(g.amount)}
                    <span className="ml-1 text-xs text-gray-400">
                      {d.monthSpent > 0 ? `${Math.round((g.amount / d.monthSpent) * 100)}%` : ""}
                    </span>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-gray-500" style={{ width: `${(g.amount / maxGroup) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
