// 자동 분류 규칙 (PRD 6장): 가맹점 / 받는 곳 / 보낸 사람. 추가·수정·삭제.

import Link from "next/link";
import { Suspense } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { ruleActionLabel, type RuleAction, type RuleKind } from "@/lib/rules";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { RuleList, type RuleItem } from "./RuleEditor";

type RuleDb = {
  id: string;
  kind: RuleKind;
  pattern: string;
  action: RuleAction;
  category_id: string | null;
  exclude_reason: string | null;
};

async function Rules() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const supabase = await createClient();
  const [{ data: rules, error }, { data: cats }] = await Promise.all([
    supabase
      .from("classify_rules")
      .select("id, kind, pattern, action, category_id, exclude_reason")
      .order("pattern")
      .returns<RuleDb[]>(),
    supabase
      .from("categories")
      .select("id, parent_id, kind, name, sort_order, is_hidden, is_temporary")
      .eq("kind", "expense")
      .returns<CategoryRow[]>(),
  ]);
  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">규칙을 불러오지 못했어요.</p>;

  const all = groupCategories(cats ?? [], "expense");
  // 이름 표시는 숨긴 분류까지, 고르기는 숨기지 않은 것만
  const nameOf = new Map<string, string>();
  for (const g of all) for (const c of g.children) nameOf.set(c.id, `${g.name} › ${c.name}${c.is_hidden || g.is_hidden ? " (숨김)" : ""}`);
  const groups: PickGroup[] = all
    .filter((g) => !g.is_hidden)
    .map((g) => ({
      id: g.id,
      name: g.name,
      temporary: g.is_temporary,
      children: g.children.filter((c) => !c.is_hidden).map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((g) => g.children.length > 0);

  const items: RuleItem[] = (rules ?? []).map((r) => ({
    id: r.id,
    kind: r.kind,
    pattern: r.pattern,
    action: r.action,
    categoryId: r.category_id,
    reason: r.exclude_reason,
    label: ruleActionLabel({
      action: r.action,
      exclude_reason: r.exclude_reason,
      categoryLabel: r.category_id ? (nameOf.get(r.category_id) ?? null) : null,
    }),
  }));
  return <RuleList rules={items} groups={groups} />;
}

export default function RulesPage() {
  return (
    <main className="space-y-4 px-4 pt-6 pb-10">
      <div className="flex items-center gap-2">
        <Link href="/settings" className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl" aria-label="설정으로">
          ‹
        </Link>
        <h1 className="text-2xl font-bold">자동 분류 규칙</h1>
      </div>
      <p className="text-xs leading-5 text-gray-500">
        새로 들어오는 자동 수집 거래에 적용돼요. 이름에 글자가 들어 있으면 그대로 분류하고 &lsquo;완료&rsquo;로 둬요. 여러 규칙이 맞으면 글자가 긴 규칙을 써요. 본인 이름이 들어간 이체는 설정의 &lsquo;본인 이름&rsquo;으로 처리해요.
      </p>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Rules />
      </Suspense>
    </main>
  );
}
