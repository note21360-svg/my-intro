// 저녁 정리 화면 '오늘 정리' (PRD 8.3): 미분류 지출, 수입 확인 대기, 확인 필요를 한 화면에.
// 날짜와 상관없이 아직 정리 안 된 것을 모두 보여준다 (오래된 것부터).

import Link from "next/link";
import { Suspense } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { addDays, kstParts } from "@/lib/kst";
import { LINK_LOOKBACK_DAYS } from "@/lib/review";
import { sourceLabel } from "@/lib/sources";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { RawReviewList, TxReviewList, type LinkCandidate, type ReviewRaw, type ReviewTx } from "./ReviewItems";

type TxDb = {
  id: string;
  kind: "expense" | "income";
  status: ReviewTx["status"];
  amount: number;
  tx_date: string;
  tx_time: string | null;
  counterparty: string | null;
  payment_method: string | null;
  card_or_account: string | null;
};
type RawDb = { id: string; source: string; title: string | null; body: string | null; received_at: string; note: string | null };

function when(iso: string): string {
  const p = kstParts(new Date(iso));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.month}/${p.day} ${two(p.hour)}:${two(p.minute)}`;
}

function Section({ title, count, hint, children }: { title: string; count: number; hint: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-bold">
          {title} <span className="tabular-nums text-gray-500">{count}</span>
        </h2>
        <p className="text-xs text-gray-400">{hint}</p>
      </div>
      {count === 0 ? <p className="rounded-2xl bg-gray-50 p-3 text-sm text-gray-500">없어요.</p> : children}
    </section>
  );
}

async function Lists() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const supabase = await createClient();
  const txCols = "id, kind, status, amount, tx_date, tx_time, counterparty, payment_method, card_or_account";

  const [{ data: cats }, { data: txs, error }, { data: raws }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
      .eq("kind", "expense")
      .returns<CategoryRow[]>(),
    supabase
      .from("transactions")
      .select(txCols)
      .in("status", ["unclassified", "income_pending", "needs_review"])
      .order("tx_date", { ascending: true })
      .order("tx_time", { ascending: true, nullsFirst: true })
      .order("created_at", { ascending: true })
      .returns<TxDb[]>(),
    supabase
      .from("raw_notifications")
      .select("id, source, title, body, received_at, note")
      .eq("result", "failed")
      .is("transaction_id", null)
      .order("received_at", { ascending: true })
      .limit(50)
      .returns<RawDb[]>(),
  ]);
  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">정리할 항목을 불러오지 못했어요.</p>;

  // 숨긴 분류는 고를 수 없다 (직접 입력과 같은 규칙)
  const groups: PickGroup[] = groupCategories(cats ?? [], "expense")
    .filter((g) => !g.is_hidden)
    .map((g) => ({
      id: g.id,
      name: g.name,
      temporary: g.is_temporary,
      children: g.children.filter((c) => !c.is_hidden).map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((g) => g.children.length > 0);

  const toItem = (t: TxDb): ReviewTx => ({
    id: t.id,
    kind: t.kind,
    status: t.status,
    amount: t.amount,
    date: t.tx_date,
    time: t.tx_time ? t.tx_time.slice(0, 5) : null,
    counterparty: t.counterparty,
    paymentMethod: t.payment_method,
    account: t.kind === "income" || t.status === "needs_review" ? t.card_or_account : null,
  });
  const all = (txs ?? []).map(toItem);
  const unclassified = all.filter((t) => t.status === "unclassified");
  const income = all.filter((t) => t.status === "income_pending");
  const review = all.filter((t) => t.status === "needs_review");
  const rawItems: ReviewRaw[] = (raws ?? []).map((r) => ({
    id: r.id,
    source: sourceLabel(r.source),
    when: when(r.received_at),
    title: r.title,
    body: r.body,
    note: r.note,
  }));
  const total = all.length + rawItems.length;

  // 환불·정산으로 줄일 수 있는 지출 후보 (입금 중 가장 이른 날 − 90일 ~ 가장 늦은 날)
  let links: LinkCandidate[] = [];
  if (income.length > 0) {
    const dates = income.map((t) => t.date).sort();
    const { data: ex } = await supabase
      .from("transactions")
      .select("id, tx_date, tx_time, amount, refunded_amount, counterparty, detail, category:category_id(name)")
      .eq("kind", "expense")
      .in("status", ["done", "unclassified"])
      .gte("tx_date", addDays(dates[0], -LINK_LOOKBACK_DAYS))
      .lte("tx_date", dates[dates.length - 1])
      .order("tx_date", { ascending: false })
      .order("tx_time", { ascending: false, nullsFirst: false })
      .limit(500)
      .returns<
        {
          id: string;
          tx_date: string;
          tx_time: string | null;
          amount: number;
          refunded_amount: number;
          counterparty: string | null;
          detail: string | null;
          category: { name: string } | null;
        }[]
      >();
    links = (ex ?? []).map((e) => ({
      id: e.id,
      date: e.tx_date,
      time: e.tx_time ? e.tx_time.slice(0, 5) : null,
      name: e.counterparty ?? e.detail ?? e.category?.name ?? "(이름 없음)",
      category: e.category?.name ?? null,
      amount: e.amount,
      refunded: e.refunded_amount,
    }));
  }

  return (
    <div className="space-y-6">
      {total === 0 && (
        <p className="rounded-2xl bg-green-50 p-4 text-base font-medium text-green-800">오늘 정리할 것이 없어요. 👍</p>
      )}
      <Section title="미분류 지출" count={unclassified.length} hint="눌러서 분류">
        <TxReviewList items={unclassified} groups={groups} />
      </Section>
      <Section title="수입 확인 대기" count={income.length} hint="급여·환불·정산·이자·기타">
        <TxReviewList items={income} groups={groups} links={links} />
      </Section>
      <Section title="확인 필요" count={review.length + rawItems.length} hint="규칙 없는 출금·해석 실패">
        <div className="space-y-2">
          {review.length > 0 && <TxReviewList items={review} groups={groups} />}
          {rawItems.length > 0 && <RawReviewList items={rawItems} />}
        </div>
      </Section>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <main className="space-y-4 px-4 pt-6 pb-10">
      <div className="flex items-center gap-2">
        <Link href="/" className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl" aria-label="홈으로">
          ‹
        </Link>
        <h1 className="text-2xl font-bold">오늘 정리</h1>
      </div>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Lists />
      </Suspense>
    </main>
  );
}
