// 분류 목록 (읽기 전용). 추가·이름 변경·순서·숨김은 다음 단위에서 만든다.

import Link from "next/link";
import { Suspense } from "react";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryGroup, type CategoryRow } from "@/lib/categories";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

function Group({ group }: { group: CategoryGroup }) {
  return (
    <li className="rounded-2xl border border-gray-200 p-4">
      <div className="flex items-center gap-2">
        <p className="text-base font-bold">{group.name}</p>
        {group.is_temporary && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">임시</span>
        )}
        {group.is_hidden && (
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">숨김</span>
        )}
        <span className="ml-auto text-xs text-gray-400">{group.children.length}개</span>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {group.children.map((c) => (
          <li
            key={c.id}
            className={`rounded-full px-3 py-1.5 text-sm ${c.is_hidden ? "bg-gray-50 text-gray-400 line-through" : "bg-gray-100"}`}
          >
            {c.name}
          </li>
        ))}
      </ul>
    </li>
  );
}

function Section({ title, groups }: { title: string; groups: CategoryGroup[] }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-gray-500">
        {title} · 대분류 {groups.length}개
      </h2>
      <ul className="space-y-3">
        {groups.map((g) => (
          <Group key={g.id} group={g} />
        ))}
      </ul>
    </section>
  );
}

async function CategoryList() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
    .returns<CategoryRow[]>();

  if (error) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">분류를 불러오지 못했어요.</p>;
  }
  if (!data || data.length === 0) {
    return <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">아직 분류가 없어요.</p>;
  }

  return (
    <div className="space-y-6">
      <Section title="지출 분류" groups={groupCategories(data, "expense")} />
      <Section title="수입 분류" groups={groupCategories(data, "income")} />
    </div>
  );
}

export default function CategoriesPage() {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <Link href="/" className="text-sm text-gray-500">
          ← 홈
        </Link>
        <h1 className="mt-2 text-2xl font-bold">분류</h1>
      </div>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <CategoryList />
      </Suspense>
    </main>
  );
}
