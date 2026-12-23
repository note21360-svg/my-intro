// 저녁 정리 화면 '오늘 정리' (PRD 8.3): 미분류 지출, 수입 확인 대기, 확인 필요를 한 화면에.
// 날짜와 상관없이 아직 정리 안 된 것을 모두 보여준다 (오래된 것부터).

import Link from "next/link";
import { Suspense } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { kstParts } from "@/lib/kst";
import { loadLinkCandidates } from "@/lib/linkCandidates";
import { sourceLabel } from "@/lib/sources";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { DupList, type DupItem } from "./DupItems";
import { RawReviewList, TxReviewList, type ReviewRaw, type ReviewTx } from "./ReviewItems";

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
  dup_of: string | null;
};
type PairDb = {
  id: string;
  source: "auto" | "manual";
  tx_time: string | null;
  counterparty: string | null;
  category_id: string | null;
  detail: string | null;
  member: { display_name: string | null } | null;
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
  const txCols = "id, kind, status, amount, tx_date, tx_time, counterparty, payment_method, card_or_account, dup_of";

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
  // 직접 입력과 카드 알림이 겹친 거래는 따로 보여준다
  const dupRows = (txs ?? []).filter((t) => t.status === "needs_review" && t.dup_of);
  const dupIds = new Set(dupRows.map((t) => t.id));
  const review = all.filter((t) => t.status === "needs_review" && !dupIds.has(t.id));
  const pairIds = dupRows.flatMap((t) => [t.id, t.dup_of as string]);
  const { data: pairs } = pairIds.length
    ? await supabase
        .from("transactions")
        .select("id, source, tx_time, counterparty, category_id, detail, member:member_id(display_name)")
        .in("id", pairIds)
        .returns<PairDb[]>()
    : { data: [] as PairDb[] };
  const catName = new Map<string, string>();
  for (const g of groupCategories(cats ?? [], "expense")) for (const c of g.children) catName.set(c.id, `${g.name} › ${c.name}`);
  const side = (p: PairDb | undefined) => ({
    who: p?.member?.display_name ?? null,
    category: p?.category_id ? (catName.get(p.category_id) ?? null) : null,
    detail: p?.detail ?? null,
    time: p?.tx_time ? p.tx_time.slice(0, 5) : null,
    merchant: p?.counterparty ?? null,
  });
  const dups: DupItem[] = dupRows.map((t) => {
    const two = (pairs ?? []).filter((p) => p.id === t.id || p.id === t.dup_of);
    return {
      id: t.id,
      date: t.tx_date,
      card: t.payment_method ?? "",
      amount: t.amount,
      manual: side(two.find((p) => p.source === "manual")),
      auto: side(two.find((p) => p.source === "auto")),
    };
  });
  const rawItems: ReviewRaw[] = (raws ?? []).map((r) => ({
    id: r.id,
    source: sourceLabel(r.source),
    when: when(r.received_at),
    title: r.title,
    body: r.body,
    note: r.note,
  }));
  const total = unclassified.length + income.length + review.length + dups.length + rawItems.length;

  // 환불·정산으로 줄일 수 있는 지출 후보
  const links = await loadLinkCandidates(supabase, income.map((t) => t.date));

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
      <Section title="확인 필요" count={dups.length + review.length + rawItems.length} hint="겹친 거래·규칙 없는 출금·해석 실패">
        <div id="check" className="space-y-2">
          {dups.length > 0 && <DupList items={dups} />}
          {review.length > 0 && <TxReviewList items={review} groups={groups} />}
          {rawItems.length > 0 && <RawReviewList items={rawItems} />}
        </div>
      </Section>
    </div>
  );
}

const DONE: Record<string, { text: string; ok: boolean }> = {
  dup: { text: "같은 날·같은 카드·같은 금액의 카드 알림이 이미 있어요. 아래 '확인 필요'에서 골라 주세요.", ok: false },
  dup_merged: { text: "하나로 합쳤어요.", ok: true },
  dup_kept: { text: "둘 다 두었어요.", ok: true },
  dup_fail: { text: "처리하지 못했어요. 새로고침해 주세요.", ok: false },
};

async function Done({ searchParams }: { searchParams: PageProps<"/review">["searchParams"] }) {
  const sp = await searchParams;
  const msg = typeof sp.done === "string" ? DONE[sp.done] : undefined;
  if (!msg) return null;
  return (
    <p role="status" className={`rounded-2xl p-3 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
      {msg.text}
    </p>
  );
}

export default function ReviewPage(props: PageProps<"/review">) {
  return (
    <main className="space-y-4 px-4 pt-6 pb-10">
      <div className="flex items-center gap-2">
        <Link href="/" className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl" aria-label="홈으로">
          ‹
        </Link>
        <h1 className="text-2xl font-bold">오늘 정리</h1>
      </div>
      <Suspense fallback={null}>
        <Done searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Lists />
      </Suspense>
    </main>
  );
}
