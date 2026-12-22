"use server";

// 수동 입력 저장. 금액·이름은 서버 로그에 남기지 않는다.

import { redirect } from "next/navigation";
import { ENTRY_ERRORS, parseEntry } from "@/lib/entry";
import { CARD_PAYMENT_METHODS } from "@/lib/sources";
import { createClient } from "@/lib/supabase/server";

export type EntryState = { error: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function saveEntry(_prev: EntryState, formData: FormData): Promise<EntryState> {
  const rawRaw = formData.get("raw_id");
  const rawId = typeof rawRaw === "string" && UUID.test(rawRaw) ? rawRaw : null;
  // 알림에서 등록할 때만 카드사 결제수단을 고를 수 있다
  const parsed = parseEntry((k) => formData.get(k), rawId ? CARD_PAYMENT_METHODS : []);
  if (!parsed.ok) return { error: ENTRY_ERRORS[parsed.error] };
  const v = parsed.value;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { data: me } = await supabase
    .from("members")
    .select("id, household_id")
    .eq("user_id", claims?.claims.sub ?? "")
    .maybeSingle<{ id: string; household_id: string }>();
  if (!me) return { error: "우리집에 등록되지 않은 계정이에요." };

  let categoryId = v.categoryId;
  if (v.kind === "income") {
    // 수입은 급여만(PRD 7장)
    const { data: salary } = await supabase
      .from("categories")
      .select("id")
      .eq("kind", "income")
      .eq("name", "급여")
      .not("parent_id", "is", null)
      .maybeSingle<{ id: string }>();
    if (!salary) return { error: "급여 분류를 찾지 못했어요." };
    categoryId = salary.id;
  }

  const { data: created, error } = await supabase.from("transactions").insert({
    household_id: me.household_id,
    member_id: me.id,
    kind: v.kind,
    amount: v.amount,
    tx_date: v.date,
    payment_method: v.paymentMethod,
    category_id: categoryId,
    detail: v.detail,
    memo: v.memo,
    status: "done",
    source: "manual",
    count_as_prev_month: v.countAsPrevMonth,
  }).select("id").single<{ id: string }>();
  if (error) {
    console.error("수동 입력 저장 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "23514"
          ? "고른 분류를 쓸 수 없어요. 숨긴 분류인지 확인해 주세요."
          : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
    };
  }

  if (rawId && created) {
    const { error: linkError } = await supabase.rpc("review_notification", {
      p_raw: rawId,
      p_action: "link",
      p_tx: created.id,
    });
    if (linkError) console.error("알림 연결 실패", linkError.code ?? "unknown");
    redirect("/review");
  }

  redirect(`/?done=${v.kind}`);
}
const backToDay = (date: string, done: string) => `/calendar?m=${date.slice(0, 7)}&d=${date}&done=${done}`;

/** 거래 수정 (달력에서). 지출/급여 종류와 출처는 바꾸지 않는다. */
export async function updateEntry(id: string, _prev: EntryState, formData: FormData): Promise<EntryState> {
  if (!UUID.test(id)) return { error: "잘못된 거래예요." };
  const parsed = parseEntry((k) => formData.get(k));
  if (!parsed.ok) return { error: ENTRY_ERRORS[parsed.error] };
  const v = parsed.value;

  const supabase = await createClient();
  const { data: tx } = await supabase
    .from("transactions")
    .select("kind, source, category_id")
    .eq("id", id)
    .maybeSingle<{ kind: string; source: string; category_id: string | null }>();
  if (!tx) return { error: "거래를 찾지 못했어요. 이미 지워졌을 수 있어요." };
  if (tx.source !== "manual") return { error: "자동 수집 거래는 여기서 고칠 수 없어요. 정리 전이면 '오늘 정리'에서 분류해요." };
  if (tx.kind !== v.kind) return { error: "지출과 급여는 서로 바꿀 수 없어요. 지우고 다시 입력해 주세요." };

  const { error } = await supabase
    .from("transactions")
    .update({
      amount: v.amount,
      tx_date: v.date,
      payment_method: v.kind === "expense" ? v.paymentMethod : null,
      // 급여는 분류가 '급여'로 고정이라 그대로 둔다
      category_id: v.kind === "expense" ? v.categoryId : tx.category_id,
      detail: v.detail,
      memo: v.memo,
      count_as_prev_month: v.countAsPrevMonth,
    })
    .eq("id", id);
  if (error) {
    console.error("거래 수정 실패", error.code ?? "unknown");
    return {
      error:
        error.code === "23514"
          ? "고른 분류를 쓸 수 없어요. 숨긴 분류인지 확인해 주세요."
          : "저장하지 못했어요. 잠시 후 다시 해 주세요.",
    };
  }
  redirect(backToDay(v.date, "edited"));
}

/** 거래 삭제 (직접 입력한 것만). */
export async function deleteEntry(id: string): Promise<EntryState> {
  if (!UUID.test(id)) return { error: "잘못된 거래예요." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .delete()
    .eq("id", id)
    .select("tx_date")
    .maybeSingle<{ tx_date: string }>();
  if (error || !data) {
    console.error("거래 삭제 실패", error?.code ?? "not_found");
    return { error: "지우지 못했어요. 자동 수집 거래는 지울 수 없어요." };
  }
  redirect(backToDay(data.tx_date, "deleted"));
}
