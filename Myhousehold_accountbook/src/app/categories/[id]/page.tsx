// 대분류 하나 편집: 이름 변경, 숨김, 소분류 추가·이름 변경·순서·숨김.

import Link from "next/link";
import { Suspense } from "react";
import { addCategory, renameCategory } from "../actions";
import { Badges, HideButton, Message, MoveButtons, inputCls, primaryBtn } from "../ui";
import { SetupNeeded } from "@/components/SetupNeeded";
import type { CategoryRow } from "@/lib/categories";
import { CATEGORY_NAME_MAX } from "@/lib/nickname";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

function RenameForm({ id, name, back }: { id: string; name: string; back: string }) {
  return (
    <form action={renameCategory} className="flex min-w-0 flex-1 gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <input
        name="name"
        defaultValue={name}
        required
        maxLength={CATEGORY_NAME_MAX}
        aria-label={`${name} 이름`}
        className={inputCls}
      />
      <button type="submit" className={primaryBtn}>
        저장
      </button>
    </form>
  );
}

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return <NotFound />;

  const supabase = await createClient();
  const cols = "id, parent_id, kind, name, sort_order, is_hidden, is_temporary";
  const { data: group } = await supabase
    .from("categories")
    .select(cols)
    .eq("id", id)
    .is("parent_id", null)
    .eq("kind", "expense")
    .maybeSingle<CategoryRow>();
  if (!group) return <NotFound />;

  const { data: children } = await supabase
    .from("categories")
    .select(cols)
    .eq("parent_id", id)
    .order("sort_order")
    .returns<CategoryRow[]>();

  const back = `/categories/${id}`;

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium text-gray-500">대분류 이름</h2>
          <Badges temporary={group.is_temporary} hidden={group.is_hidden} />
        </div>
        <div className="flex gap-2">
          <RenameForm id={group.id} name={group.name} back={back} />
        </div>
        <div className="flex justify-end">
          <HideButton id={group.id} back={back} hidden={group.is_hidden} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-gray-500">소분류 {children?.length ?? 0}개</h2>
        <ul className="space-y-2">
          {(children ?? []).map((c) => (
            <li
              key={c.id}
              className={`space-y-2 rounded-2xl border p-3 ${c.is_hidden ? "border-dashed border-gray-300 bg-gray-50" : "border-gray-200"}`}
            >
              <div className="flex gap-2">
                <RenameForm id={c.id} name={c.name} back={back} />
              </div>
              <div className="flex items-center justify-end gap-2">
                <Badges hidden={c.is_hidden} />
                <MoveButtons id={c.id} back={back} label={c.name} />
                <HideButton id={c.id} back={back} hidden={c.is_hidden} />
              </div>
            </li>
          ))}
        </ul>
        <form action={addCategory} className="flex gap-2 rounded-2xl border border-gray-200 p-3">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="parent_id" value={group.id} />
          <input name="name" required maxLength={CATEGORY_NAME_MAX} placeholder="새 소분류 이름" className={inputCls} />
          <button type="submit" className={primaryBtn}>
            추가
          </button>
        </form>
      </section>
    </div>
  );
}

function NotFound() {
  return <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">편집할 수 있는 대분류가 아니에요.</p>;
}

export default function CategoryEditPage(props: PageProps<"/categories/[id]">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <Link href="/categories" className="text-sm text-gray-500">
          ← 분류
        </Link>
        <h1 className="mt-2 text-2xl font-bold">분류 편집</h1>
      </div>
      <Suspense>
        <Message searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Editor params={props.params} />
      </Suspense>
    </main>
  );
}
