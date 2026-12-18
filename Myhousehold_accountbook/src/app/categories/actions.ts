"use server";

// 분류 편집. 모든 변경은 DB의 행 단위 보안과 권한으로 한 번 더 막힌다.

import { redirect } from "next/navigation";
import { CATEGORY_NAME_MAX, normalizeName } from "@/lib/nickname";
import { createClient } from "@/lib/supabase/server";

/** 돌아갈 주소는 분류 화면 안으로만 허용한다. */
function backTo(formData: FormData): string {
  const back = formData.get("back");
  return typeof back === "string" && /^\/categories(\/[0-9a-f-]{36})?$/.test(back) ? back : "/categories";
}

function idOf(formData: FormData, key = "id"): string | null {
  const v = formData.get(key);
  return typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : null;
}

function done(back: string, error?: { code?: string } | null): never {
  if (!error) redirect(`${back}?msg=ok`);
  const code = error.code === "23505" ? "dup" : error.code === "23514" ? "name" : "fail";
  redirect(`${back}?msg=${code}`);
}

export async function addCategory(formData: FormData) {
  const back = backTo(formData);
  const name = normalizeName(formData.get("name"), CATEGORY_NAME_MAX);
  if (!name) redirect(`${back}?msg=name`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_category", {
    p_parent_id: idOf(formData, "parent_id"),
    p_name: name,
  });
  done(back, error);
}

export async function renameCategory(formData: FormData) {
  const back = backTo(formData);
  const id = idOf(formData);
  const name = normalizeName(formData.get("name"), CATEGORY_NAME_MAX);
  if (!id || !name) redirect(`${back}?msg=name`);
  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ name }).eq("id", id);
  done(back, error);
}

export async function setCategoryHidden(formData: FormData) {
  const back = backTo(formData);
  const id = idOf(formData);
  if (!id) redirect(`${back}?msg=fail`);
  const supabase = await createClient();
  const { error } = await supabase
    .from("categories")
    .update({ is_hidden: formData.get("hidden") === "1" })
    .eq("id", id);
  done(back, error);
}

export async function moveCategory(formData: FormData) {
  const back = backTo(formData);
  const id = idOf(formData);
  if (!id) redirect(`${back}?msg=fail`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_category", { p_id: id, p_up: formData.get("dir") === "up" });
  done(back, error);
}
