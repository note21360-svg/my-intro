// 직접 입력 (현금·기타결제·내 카드 지출, 급여). 결제수단에는 로그인한 사람의 카드만 나온다 (설정 › 사용 카드).

import { Suspense } from "react";
import { EntryForm, type PickGroup } from "./EntryForm";
import { MemberAvatar } from "@/components/MemberAvatar";
import { SetupNeeded } from "@/components/SetupNeeded";
import { groupCategories, type CategoryRow } from "@/lib/categories";
import { paymentChoices } from "@/lib/cards";
import { isValidYmd } from "@/lib/entry";
import { CARD_PAYMENT_METHODS, sourceLabel } from "@/lib/sources";
import { todayKst } from "@/lib/kst";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  const { data: claims } = await supabase.auth.getClaims();
  const { data: me } = await supabase
    .from("members")
    .select("id, display_name, color_index")
    .eq("user_id", claims?.claims.sub ?? "")
    .maybeSingle<{ id: string; display_name: string | null; color_index: number | null }>();
  const { data: cards } = await supabase
    .from("member_cards")
    .select("name")
    .eq("member_id", me?.id ?? "")
    .order("created_at")
    .returns<{ name: string }[]>();
  const myCards = (cards ?? []).map((c) => c.name);
  const { data: last } = await supabase
    .from("transactions")
    .select("payment_method, category_id")
    .eq("member_id", me?.id ?? "")
    .eq("source", "manual")
    .eq("kind", "expense")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ payment_method: string | null; category_id: string | null }>();

  // 정리 화면의 '거래로 등록': 해석하지 못한 알림 원문을 보면서 직접 입력한다
  const rawParam = typeof sp.raw === "string" && UUID.test(sp.raw) ? sp.raw : null;
  const { data: raw } = rawParam
    ? await supabase
        .from("raw_notifications")
        .select("id, source, title, body")
        .eq("id", rawParam)
        .eq("result", "failed")
        .is("transaction_id", null)
        .maybeSingle<{ id: string; source: string; title: string | null; body: string | null }>()
    : { data: null };

  return (
    <>
      {me && (
        <p className="flex items-center gap-2 text-sm text-gray-600">
          <MemberAvatar name={me.display_name} colorIndex={me.color_index} />
          <span>
            <b className="text-gray-900">{me.display_name ?? "나"}</b> 입력 · 결제수단에 내 카드가 나와요
          </span>
        </p>
      )}
      {raw && (
        <div className="space-y-1 rounded-2xl bg-amber-50 p-3">
          <p className="text-xs font-medium text-amber-900">받은 알림 원문 ({sourceLabel(raw.source)}) · 보고 입력해 주세요</p>
          {raw.title && <p className="text-sm font-semibold break-all">{raw.title}</p>}
          {raw.body && <p className="text-sm whitespace-pre-wrap break-all">{raw.body}</p>}
        </div>
      )}
      <EntryForm
        today={isValidYmd(sp.date) ? sp.date : todayKst()}
        groups={groups}
        lastPayment={raw ? null : (last?.payment_method ?? null)}
        lastCategoryId={last?.category_id ?? null}
        paymentOptions={raw ? paymentChoices([...CARD_PAYMENT_METHODS, ...myCards]) : paymentChoices(myCards)}
        rawId={raw?.id}
      />
    </>
  );
}

export default function EntryPage(props: PageProps<"/entry">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">직접 입력</h1>
      </div>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
