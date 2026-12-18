"use server";

// 분류 편집. 화면에서 바로 부르고 결과만 돌려준다.
// 모든 변경은 DB의 행 단위 보안과 권한으로 한 번 더 막힌다.

import { CATEGORY_NAME_MAX, normalizeName } from "@/lib/nickname";
import { createClient } from "@/lib/supabase/server";

export type EditResult = { error: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME_ERROR = `이름은 1~${CATEGORY_NAME_MAX}자로 입력해 주세요.`;

function result(error: { code?: string } | null): EditResult {
  if (!error) return { error: null };
  if (error.code === "23505") return { error: "같은 이름이 이미 있어요." };
  if (error.code === "23514") return { error: "이 분류에는 할 수 없는 변경이에요." };
  console.error("분류 편집 실패", error.code ?? "unknown");
  return { error: "저장하지 못했어요. 잠시 후 다시 해 주세요." };
}

export async function addCategory(parentId: string | null, rawName: string): Promise<EditResult> {
  const name = normalizeName(rawName, CATEGORY_NAME_MAX);
  if (!name) return { error: NAME_ERROR };
  if (parentId !== null && !UUID.test(parentId)) return { error: "잘못된 대분류예요." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_category", { p_parent_id: parentId, p_name: name });
  return result(error);
}

export async function renameCategory(id: string, rawName: string): Promise<EditResult> {
  const name = normalizeName(rawName, CATEGORY_NAME_MAX);
  if (!name) return { error: NAME_ERROR };
  if (!UUID.test(id)) return { error: "잘못된 분류예요." };
  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ name }).eq("id", id);
  return result(error);
}

export async function setCategoryHidden(id: string, hidden: boolean): Promise<EditResult> {
  if (!UUID.test(id)) return { error: "잘못된 분류예요." };
  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ is_hidden: hidden }).eq("id", id);
  return result(error);
}

/** 같은 단계의 분류를 새 순서대로 저장한다. */
export async function reorderCategories(ids: string[]): Promise<EditResult> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every((i) => UUID.test(i))) {
    return { error: "잘못된 순서예요." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("reorder_categories", { p_ids: ids });
  return result(error);
}
