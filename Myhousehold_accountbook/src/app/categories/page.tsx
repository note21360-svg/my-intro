// 분류 목록과 대분류 편집(추가·순서·숨김). 소분류는 대분류의 '편집'에서 고친다.
// 수입 분류는 '급여' 하나로 고정이다(PRD 7장).

import Link from "next/link";
import { Suspense } from "react";
import { addCategory } from "./actions";
import { Badges, HideButton, Message, MoveButtons, inputCls, primaryBtn } from "./ui";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryGroup, type CategoryRow } from "@/lib/categories";
import { CATEGORY_NAME_MAX } from "@/lib/nickname";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const BACK = "/categories";

function ExpenseGroup({ group }: { group: CategoryGroup }) {
  return (
    <li className={`rounded-2xl border p-4 ${group.is_hidden ? "border-dashed border-gray-300 bg-gray-50" : "border-gray-200"}`}>
      <div className="flex items-center gap-2">
        <p className={`text-base font-bold ${group.is_hidden ? "text-gray-400" : ""}`}>{group.name}</p>
        <Badges temporary={group.is_temporary} hidden={group.is_hidden} />
        <Link
          href={`/categories/${group.id}`}
          className="ml-auto flex h-11 items-center rounded-xl bg-gray-100 px-4 text-sm font-medium active:bg-gray-200"
        >
          편집
        </Link>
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
      <div className="mt-3 flex items-center justify-end gap-2">
        <MoveButtons id={group.id} back={BACK} label={group.name} />
        <HideButton id={group.id} back={BACK} hidden={group.is_hidden} />
      </div>
    </li>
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

  const expense = groupCategories(data, "expense");
  const income = groupCategories(data, "income");

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-gray-500">지출 분류 · 대분류 {expense.length}개</h2>
        <ul className="space-y-3">
          {expense.map((g) => (
            <ExpenseGroup key={g.id} group={g} />
          ))}
        </ul>
        <form action={addCategory} className="flex gap-2 rounded-2xl border border-gray-200 p-3">
          <input type="hidden" name="back" value={BACK} />
          <input name="name" required maxLength={CATEGORY_NAME_MAX} placeholder="새 대분류 이름" className={inputCls} />
          <button type="submit" className={primaryBtn}>
            대분류 추가
          </button>
        </form>
        <p className="text-xs text-gray-500">
          숨긴 분류는 새 거래에서 고를 수 없지만, 이미 기록된 거래에는 그대로 남아요.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-gray-500">수입 분류</h2>
        <ul className="space-y-3">
          {income.map((g) => (
            <li key={g.id} className="rounded-2xl border border-gray-200 p-4">
              <p className="text-base font-bold">{g.name}</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {g.children.map((c) => (
                  <li key={c.id} className="rounded-full bg-gray-100 px-3 py-1.5 text-sm">
                    {c.name}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500">수입은 급여만 써요. 급여가 아닌 입금은 수입으로 잡지 않아요.</p>
      </section>
    </div>
  );
}

export default function CategoriesPage(props: PageProps<"/categories">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <Link href="/" className="text-sm text-gray-500">
          ← 홈
        </Link>
        <h1 className="mt-2 text-2xl font-bold">분류</h1>
      </div>
      <Suspense>
        <Message searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <CategoryList />
      </Suspense>
    </main>
  );
}
