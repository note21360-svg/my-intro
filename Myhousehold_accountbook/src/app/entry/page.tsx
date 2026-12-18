// 직접 입력 (현금·기타결제 지출, 급여).

import Link from "next/link";
import { Suspense } from "react";
import { EntryForm, type PickGroup } from "./EntryForm";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { isValidYmd } from "@/lib/entry";
import { todayKst } from "@/lib/kst";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const sp = await searchParams;
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("categories")
    .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
    .eq("kind", "expense")
    .returns<CategoryRow[]>();

  // 숨긴 분류는 새 거래에서 고를 수 없다.
  const groups: PickGroup[] = groupCategories(rows ?? [], "expense")
    .filter((g) => !g.is_hidden)
    .map((g) => ({
      id: g.id,
      name: g.name,
      temporary: g.is_temporary,
      children: g.children.filter((c) => !c.is_hidden).map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((g) => g.children.length > 0);

  // 마지막으로 쓴 결제수단과 분류를 기본값으로 (PRD 8.2)
  const { data: me } = await supabase.from("members").select("id").maybeSingle<{ id: string }>();
  const { data: last } = await supabase
    .from("transactions")
    .select("payment_method, category_id")
    .eq("member_id", me?.id ?? "")
    .eq("source", "manual")
    .eq("kind", "expense")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ payment_method: string | null; category_id: string | null }>();

  return (
    <EntryForm
      today={isValidYmd(sp.date) ? sp.date : todayKst()}
      groups={groups}
      lastPayment={last?.payment_method ?? null}
      lastCategoryId={last?.category_id ?? null}
    />
  );
}

export default function EntryPage(props: PageProps<"/entry">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <Link href="/" className="text-sm text-gray-500">
          ← 홈
        </Link>
        <h1 className="mt-2 text-2xl font-bold">직접 입력</h1>
      </div>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
