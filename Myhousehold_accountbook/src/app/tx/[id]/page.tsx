// 거래 수정·삭제 (PRD 8.7: 달력 날짜 목록에서 연다).

import { Suspense } from "react";
import { DeleteButton } from "./DeleteButton";
import { EntryForm, type PickGroup } from "@/app/entry/EntryForm";
import { paymentChoices } from "@/lib/cards";
import { updateEntry } from "@/app/entry/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { todayKst } from "@/lib/kst";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

type Tx = {
  id: string;
  kind: "expense" | "income" | "excluded";
  source: "auto" | "manual";
  amount: number;
  tx_date: string;
  payment_method: string | null;
  member_id: string | null;
  category_id: string | null;
  detail: string | null;
  memo: string | null;
  count_as_prev_month: boolean;
};

function Notice({ text }: { text: string }) {
  return <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">{text}</p>;
}

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return <Notice text="거래를 찾지 못했어요." />;

  const supabase = await createClient();
  const [{ data: tx }, { data: rows }] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, kind, source, amount, tx_date, payment_method, category_id, detail, memo, count_as_prev_month, member_id")
      .eq("id", id)
      .maybeSingle<Tx>(),
    supabase
      .from("categories")
      .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
      .eq("kind", "expense")
      .returns<CategoryRow[]>(),
  ]);

  if (!tx) return <Notice text="거래를 찾지 못했어요. 이미 지워졌을 수 있어요." />;
  if (tx.source !== "manual" || tx.kind === "excluded") {
    return <Notice text="자동 수집 거래는 여기서 고칠 수 없어요. 정리 전이면 '오늘 정리'에서 분류해요." />;
  }

  // 숨긴 분류는 새로 고를 수 없지만, 이 거래가 이미 쓰고 있으면 그대로 보여준다.
  const keep = (c: { id: string; is_hidden: boolean }) => !c.is_hidden || c.id === tx.category_id;
  const groups: PickGroup[] = groupCategories(rows ?? [], "expense")
    .filter((g) => !g.is_hidden || g.children.some((c) => c.id === tx.category_id))
    .map((g) => ({
      id: g.id,
      name: g.name,
      temporary: g.is_temporary,
      children: g.children.filter(keep).map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((g) => g.children.length > 0);

  // 결제수단: 현금·기타결제 + 입력한 사람의 카드 + 이 거래가 지금 쓰는 결제수단
  const { data: cards } = await supabase
    .from("member_cards")
    .select("name")
    .eq("member_id", tx.member_id ?? "")
    .order("created_at")
    .returns<{ name: string }[]>();

  return (
    <div className="space-y-6">
      <EntryForm
        today={todayKst()}
        groups={groups}
        lastPayment={null}
        lastCategoryId={null}
        paymentOptions={paymentChoices((cards ?? []).map((c) => c.name), tx.payment_method)}
        initial={{
          kind: tx.kind,
          amount: tx.amount,
          date: tx.tx_date,
          paymentMethod: tx.payment_method,
          categoryId: tx.category_id,
          prevMonth: tx.count_as_prev_month,
          detail: tx.detail,
          memo: tx.memo,
        }}
        submit={updateEntry.bind(null, tx.id)}
        footer={<DeleteButton id={tx.id} />}
      />
    </div>
  );
}

export default function TxPage(props: PageProps<"/tx/[id]">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <h1 className="text-2xl font-bold">거래 고치기</h1>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Editor params={props.params} />
      </Suspense>
    </main>
  );
}
