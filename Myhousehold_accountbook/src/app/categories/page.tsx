// 분류 보기·편집 (PRD 7장). 수입 분류는 '급여' 하나로 고정.

import Link from "next/link";
import { Suspense } from "react";
import { CategoryEditor, type EditGroup } from "./CategoryEditor";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryGroup, type CategoryRow } from "@/lib/categories";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

function toEdit(groups: CategoryGroup[], usage: Map<string, number>): EditGroup[] {
  return groups.map((g) => {
    const children = g.children.map((c) => ({
      id: c.id,
      name: c.name,
      hidden: c.is_hidden,
      temporary: c.is_temporary,
      usage: usage.get(c.id) ?? 0,
    }));
    return {
      id: g.id,
      name: g.name,
      hidden: g.is_hidden,
      temporary: g.is_temporary,
      usage: children.reduce((sum, c) => sum + c.usage, 0),
      children,
    };
  });
}

async function Editor() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const supabase = await createClient();
  const [{ data, error }, { data: usageRows }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
      .returns<CategoryRow[]>(),
    supabase.rpc("category_usage"),
  ]);

  if (error) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">분류를 불러오지 못했어요.</p>;
  }
  if (!data || data.length === 0) {
    return <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">아직 분류가 없어요.</p>;
  }

  const rows = (usageRows ?? []) as { category_id: string; tx_count: number | string }[];
  const usage = new Map<string, number>(rows.map((u) => [u.category_id, Number(u.tx_count)]));
  return (
    <CategoryEditor
      groups={toEdit(groupCategories(data, "expense"), usage)}
      income={toEdit(groupCategories(data, "income"), usage)}
    />
  );
}

export default function CategoriesPage() {
  return (
    <main className="space-y-2 px-4 py-6">
      <div>
        <Link href="/" className="text-sm text-gray-500">
          ← 홈
        </Link>
        <h1 className="mt-2 text-2xl font-bold">분류</h1>
      </div>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Editor />
      </Suspense>
    </main>
  );
}
