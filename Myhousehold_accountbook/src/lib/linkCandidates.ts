// 환불·정산으로 줄일 수 있는 지출 후보 불러오기 (오늘 정리, 거래 분류가 같이 쓴다).
// 입금 중 가장 이른 날 − 90일 ~ 가장 늦은 날 사이의 지출(확정·미분류).

import type { createClient } from "@/lib/supabase/server";
import { addDays } from "./kst";
import { LINK_LOOKBACK_DAYS } from "./review";

export type LinkCandidate = {
  id: string;
  date: string;
  time: string | null;
  name: string;
  category: string | null;
  amount: number;
  refunded: number;
};

type Row = {
  id: string;
  tx_date: string;
  tx_time: string | null;
  amount: number;
  refunded_amount: number;
  counterparty: string | null;
  detail: string | null;
  category: { name: string } | null;
};

export async function loadLinkCandidates(
  supabase: Awaited<ReturnType<typeof createClient>>,
  depositDates: string[],
): Promise<LinkCandidate[]> {
  if (depositDates.length === 0) return [];
  const dates = [...depositDates].sort();
  const { data } = await supabase
    .from("transactions")
    .select("id, tx_date, tx_time, amount, refunded_amount, counterparty, detail, category:category_id(name)")
    .eq("kind", "expense")
    .in("status", ["done", "unclassified"])
    .gte("tx_date", addDays(dates[0], -LINK_LOOKBACK_DAYS))
    .lte("tx_date", dates[dates.length - 1])
    .order("tx_date", { ascending: false })
    .order("tx_time", { ascending: false, nullsFirst: false })
    .limit(500)
    .returns<Row[]>();
  return (data ?? []).map((e) => ({
    id: e.id,
    date: e.tx_date,
    time: e.tx_time ? e.tx_time.slice(0, 5) : null,
    name: e.counterparty ?? e.detail ?? e.category?.name ?? "(이름 없음)",
    category: e.category?.name ?? null,
    amount: e.amount,
    refunded: e.refunded_amount,
  }));
}
