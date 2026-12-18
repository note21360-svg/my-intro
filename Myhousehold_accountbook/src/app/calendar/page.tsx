// 달력 (PRD 8.7): 월 달력(월요일 시작), 날짜별 지출과 색, 주 합계/주 예산, 월 이동, 월 합계.

import { Suspense } from "react";
import { CalendarView, type DayTx } from "./CalendarView";
import { DoneNotice } from "@/components/DoneNotice";
import { SetupNeeded } from "@/components/SetupNeeded";
import { buildCalendar, calendarIncomeFrom, calendarRange, isValidYm } from "@/lib/calendar";
import { addMonths, monthOf, todayKst, type YMD } from "@/lib/kst";
import { isValidYmd } from "@/lib/entry";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { TX_SELECT, toExpenses, toIncomes, type TxRow } from "@/lib/transactions";

async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const sp = await searchParams;
  const today = todayKst();
  const month = isValidYm(sp.m) ? sp.m : monthOf(today);
  const { from, to } = calendarRange(month);
  const incomeFrom = calendarIncomeFrom(month);

  const supabase = await createClient();
  const [{ data: rows, error }, { data: members }, { data: me }] = await Promise.all([
    supabase
      .from("transactions")
      .select(TX_SELECT)
      .gte("tx_date", incomeFrom < from ? incomeFrom : from)
      .lte("tx_date", to)
      .order("created_at", { ascending: true })
      .returns<TxRow[]>(),
    supabase.from("members").select("id, is_income_counted").returns<{ id: string; is_income_counted: boolean }[]>(),
    supabase.from("members").select("households(monthly_saving)").maybeSingle<{ households: { monthly_saving: number } | null }>(),
  ]);

  if (error || !me?.households) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">달력을 불러오지 못했어요.</p>;
  }

  const tx = rows ?? [];
  const counted = new Set((members ?? []).filter((m) => m.is_income_counted).map((m) => m.id));
  const cal = buildCalendar(month, toIncomes(tx, counted), toExpenses(tx), me.households.monthly_saving);

  // 날짜별 거래 목록 (달력에 보이는 날짜만)
  const byDate: Record<YMD, DayTx[]> = {};
  for (const t of tx) {
    if (t.tx_date < from) continue;
    (byDate[t.tx_date] ??= []).push({
      id: t.id,
      kind: t.kind,
      status: t.status,
      amount: t.amount,
      paymentMethod: t.payment_method,
      detail: t.detail,
      memo: t.memo,
      group: t.category?.parent?.name ?? null,
      category: t.category?.name ?? null,
      prevMonth: t.count_as_prev_month,
      manual: t.source === "manual",
    });
  }

  return (
    <CalendarView
      key={month}
      cal={cal}
      byDate={byDate}
      today={today}
      prevHref={`/calendar?m=${addMonths(month, -1)}`}
      nextHref={`/calendar?m=${addMonths(month, 1)}`}
      thisMonthHref={month === monthOf(today) ? null : "/calendar"}
      initialSelected={isValidYmd(sp.d) && sp.d >= from && sp.d <= to ? sp.d : null}
    />
  );
}

export default function CalendarPage(props: PageProps<"/calendar">) {
  return (
    <main className="space-y-3 px-4 pt-6 pb-10">
      <Suspense>
        <DoneNotice searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Calendar searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
