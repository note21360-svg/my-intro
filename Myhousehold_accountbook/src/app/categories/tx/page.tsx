// 분류 탭 › 거래 분류: 오늘을 비롯한 한 달 거래의 분류를 고친다.
// - 자동 수집 거래: 눌러서 펼치고 다시 분류 (이미 정리한 것도 됨. 저장할 때 정리 전 상태로 되돌린 뒤 다시 저장)
// - 직접 입력 거래: 수정 화면으로
// - 취소된 거래: 고칠 수 없음

import Link from "next/link";
import { Suspense } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { TxReviewList, type DepositType, type Preset, type ReviewTx } from "@/app/review/ReviewItems";
import { SetupNeeded } from "@/components/SetupNeeded";
import { isValidYm } from "@/lib/calendar";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { addMonths, daysInMonth, isoWeekday, monthOf, parseYmd, todayKst, type YMD } from "@/lib/kst";
import { loadLinkCandidates } from "@/lib/linkCandidates";
import { reopenTarget } from "@/lib/review";
import { matchRule, type RuleLite } from "@/lib/rules";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { txLabel } from "@/lib/transactions";

const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];
const nav = "flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl active:bg-gray-200";

type Row = {
  id: string;
  kind: "expense" | "income" | "excluded";
  exclude_reason: string | null;
  status: "unclassified" | "done" | "income_pending" | "needs_review" | "cancelled";
  amount: number;
  tx_date: string;
  tx_time: string | null;
  counterparty: string | null;
  payment_method: string | null;
  card_or_account: string | null;
  detail: string | null;
  memo: string | null;
  source: "auto" | "manual";
  linked_tx_id: string | null;
  category_id: string | null;
  count_as_prev_month: boolean;
  category: { name: string; parent: { name: string } | null } | null;
};

function labelOf(r: Row): string {
  const base = txLabel({ kind: r.kind, status: r.status, categoryName: r.category?.name ?? null, excludeReason: r.exclude_reason });
  if (r.status === "cancelled") return "취소됨";
  return r.category?.parent && r.kind !== "excluded" ? `${r.category.parent.name} › ${base}` : base;
}

/** 지금 분류를 패널의 처음 선택값으로 (정리 전 거래는 비워 둔다) */
function presetOf(r: Row, deposit: boolean): Preset | undefined {
  if (r.status !== "done") return undefined;
  if (deposit) {
    const reason = r.exclude_reason;
    const type: DepositType | null =
      r.kind === "income"
        ? r.category?.name === "급여"
          ? "salary"
          : "other"
        : reason === "refund" || reason === "settlement" || reason === "interest"
          ? reason
          : reason === "not_income"
            ? "other"
            : null;
    return { depositType: type, prevMonth: r.count_as_prev_month };
  }
  return r.kind === "excluded" ? { reason: r.exclude_reason } : { categoryId: r.category_id };
}

function toItem(r: Row, rules: RuleLite[]): ReviewTx {
  const target = reopenTarget({ kind: r.kind, status: r.status, excludeReason: r.exclude_reason, paymentMethod: r.payment_method });
  const deposit = target === "income_pending";
  return {
    id: r.id,
    kind: deposit || r.kind === "income" ? "income" : "expense",
    status: target ?? "unclassified",
    amount: r.amount,
    date: r.tx_date,
    time: r.tx_time ? r.tx_time.slice(0, 5) : null,
    counterparty: r.counterparty ?? r.detail,
    paymentMethod: r.payment_method,
    account: deposit || target === "needs_review" ? r.card_or_account : null,
    label: labelOf(r),
    detail: r.detail,
    memo: r.memo,
    reopen: r.status === "done",
    linkedId: r.linked_tx_id,
    href: r.source === "manual" && r.kind !== "excluded" ? `/tx/${r.id}` : null,
    locked: r.status === "cancelled" || (r.source === "manual" && r.kind === "excluded"),
    preset: presetOf(r, deposit),
    rule:
      r.source === "auto" && target && target !== "income_pending"
        ? matchRule(rules, target === "needs_review" ? "receiver" : "merchant", r.counterparty)
        : null,
  };
}

async function List({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const sp = await searchParams;
  const today = todayKst();
  const month = isValidYm(sp.m) ? sp.m : monthOf(today);
  const from = `${month}-01`;
  const to = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

  const supabase = await createClient();
  const [{ data, error }, { data: cats }, { data: rules }] = await Promise.all([
    supabase
      .from("transactions")
      .select(
        "id, kind, exclude_reason, status, amount, tx_date, tx_time, counterparty, payment_method, card_or_account, detail, memo, source, linked_tx_id, category_id, count_as_prev_month, category:category_id(name, parent:parent_id(name))",
      )
      .gte("tx_date", from)
      .lte("tx_date", to)
      .order("tx_date", { ascending: false })
      .order("tx_time", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .returns<Row[]>(),
    supabase
      .from("categories")
      .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
      .eq("kind", "expense")
      .returns<CategoryRow[]>(),
    supabase.from("classify_rules").select("id, kind, pattern, created_at").returns<RuleLite[]>(),
  ]);
  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">거래를 불러오지 못했어요.</p>;

  const groups: PickGroup[] = groupCategories(cats ?? [], "expense")
    .filter((g) => !g.is_hidden)
    .map((g) => ({
      id: g.id,
      name: g.name,
      temporary: g.is_temporary,
      children: g.children.filter((c) => !c.is_hidden).map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((g) => g.children.length > 0);

  const items = (data ?? []).map((r) => toItem(r, rules ?? []));
  const links = await loadLinkCandidates(
    supabase,
    items.filter((t) => t.kind === "income" && !t.href && !t.locked).map((t) => t.date),
  );

  const byDate: { date: YMD; items: ReviewTx[] }[] = [];
  for (const t of items) {
    const last = byDate[byDate.length - 1];
    if (last && last.date === t.date) last.items.push(t);
    else byDate.push({ date: t.date, items: [t] });
  }
  const { year, month: mm } = parseYmd(from);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link href={`/categories/tx?m=${addMonths(month, -1)}`} className={nav} aria-label="이전 달">
          ‹
        </Link>
        <div className="text-center">
          <p className="text-lg font-bold">
            {year}년 {mm}월
          </p>
          {month !== monthOf(today) && (
            <Link href="/categories/tx" className="text-sm text-gray-500 underline">
              이번 달로
            </Link>
          )}
        </div>
        <Link href={`/categories/tx?m=${addMonths(month, 1)}`} className={nav} aria-label="다음 달">
          ›
        </Link>
      </div>
      <p className="rounded-2xl bg-gray-50 p-3 text-xs leading-5 text-gray-500">
        거래를 누르면 분류를 다시 고를 수 있어요. 이미 정리한 거래도 고칠 수 있어요. 직접 입력한 거래(›)는 수정 화면으로 가요.
      </p>
      {byDate.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">이 달에는 거래가 없어요.</p>
      ) : (
        byDate.map((g) => {
          const d = parseYmd(g.date);
          return (
            <section key={g.date} className="space-y-1.5">
              <h2 className="px-1 text-sm font-medium text-gray-700">
                {g.date === today ? "오늘 · " : ""}
                {d.month}월 {d.day}일 ({WEEKDAY[isoWeekday(g.date)]})
              </h2>
              <TxReviewList items={g.items} groups={groups} links={links} />
            </section>
          );
        })
      )}
    </div>
  );
}

export default function TxClassifyPage(props: PageProps<"/categories/tx">) {
  return (
    <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
      <List searchParams={props.searchParams} />
    </Suspense>
  );
}
