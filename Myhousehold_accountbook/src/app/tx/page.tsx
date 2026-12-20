// 전체 거래 목록: 한 달 거래를 최신순으로, 날짜별로 묶어 보여준다.
// 홈 '최근 입력'의 '전체 보기'에서 들어온다. 직접 입력한 거래는 눌러서 수정·삭제.

import Link from "next/link";
import { Suspense } from "react";
import { SetupNeeded } from "@/components/SetupNeeded";
import { TxItem, toDayTx } from "@/components/TxItem";
import { isValidYm } from "@/lib/calendar";
import { addMonths, daysInMonth, isoWeekday, monthOf, parseYmd, todayKst, type YMD } from "@/lib/kst";
import { formatWon } from "@/lib/money";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { TX_SELECT, countsAsExpense, spentAmount, type TxRow } from "@/lib/transactions";

const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];
const nav =
  "flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl active:bg-gray-200";

async function TxList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const sp = await searchParams;
  const today = todayKst();
  const month = isValidYm(sp.m) ? sp.m : monthOf(today);
  const from = `${month}-01`;
  const to = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .select(TX_SELECT)
    .gte("tx_date", from)
    .lte("tx_date", to)
    .order("tx_date", { ascending: false })
    .order("tx_time", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .returns<TxRow[]>();

  if (error) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">거래를 불러오지 못했어요.</p>;
  }

  const rows = data ?? [];
  const groups: { date: YMD; spent: number; items: TxRow[] }[] = [];
  for (const t of rows) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== t.tx_date) {
      g = { date: t.tx_date, spent: 0, items: [] };
      groups.push(g);
    }
    g.items.push(t);
    if (countsAsExpense(t)) g.spent += spentAmount(t);
  }
  const monthSpent = groups.reduce((s, g) => s + g.spent, 0);
  const { year, month: mm } = parseYmd(from);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link href={`/tx?m=${addMonths(month, -1)}`} className={nav} aria-label="이전 달">
          ‹
        </Link>
        <div className="text-center">
          <p className="text-lg font-bold">
            {year}년 {mm}월
          </p>
          {month !== monthOf(today) && (
            <Link href="/tx" className="text-sm text-gray-500 underline">
              이번 달로
            </Link>
          )}
        </div>
        <Link href={`/tx?m=${addMonths(month, 1)}`} className={nav} aria-label="다음 달">
          ›
        </Link>
      </div>

      <Link
        href={month === monthOf(today) ? "/calendar" : `/calendar?m=${month}`}
        className="flex h-11 items-center justify-center rounded-2xl border border-gray-200 text-sm font-medium text-gray-700 active:bg-gray-50"
      >
        {mm}월 달력으로 보기 ›
      </Link>

      <p className="flex justify-between rounded-2xl bg-gray-50 p-3 text-sm">
        <span className="text-gray-500">거래 {rows.length}건</span>
        <span>
          지출 합계 <b className="tabular-nums">{formatWon(monthSpent)}</b>
        </span>
      </p>

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">
          이 달에는 거래가 없어요.
        </p>
      ) : (
        groups.map((g) => {
          const d = parseYmd(g.date);
          return (
            <section key={g.date} className="space-y-1.5">
              <h2 className="flex justify-between px-1 text-sm">
                <span className="font-medium text-gray-700">
                  {d.month}월 {d.day}일 ({WEEKDAY[isoWeekday(g.date)]})
                </span>
                {g.spent > 0 && <span className="tabular-nums text-gray-500">{formatWon(g.spent)}</span>}
              </h2>
              <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
                {g.items.map((t) => (
                  <TxItem key={t.id} t={toDayTx(t)} />
                ))}
              </ul>
            </section>
          );
        })
      )}

      <p className="text-center text-xs text-gray-400">› 표시가 있는 거래는 눌러서 고치거나 지울 수 있어요.</p>
    </div>
  );
}

export default function TxListPage(props: PageProps<"/tx">) {
  return (
    <main className="space-y-4 px-4 pt-6 pb-10">
      <h1 className="text-2xl font-bold">전체 거래</h1>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <TxList searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
