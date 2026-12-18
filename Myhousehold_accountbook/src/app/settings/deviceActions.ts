"use server";

// 기기 토큰 발급·폐기 (PRD 10.3). 토큰 원래 값은 발급 결과로 한 번만 돌려주고 어디에도 기록하지 않는다.

import { revalidatePath } from "next/cache";
import { DEVICE_NAME_MAX, generateDeviceToken, hashDeviceToken } from "@/lib/deviceToken";
import { normalizeName } from "@/lib/nickname";
import { createClient } from "@/lib/supabase/server";

export type IssueState = { token?: string; name?: string; error?: string } | null;

export async function issueDeviceToken(_prev: IssueState, formData: FormData): Promise<IssueState> {
  const name = normalizeName(formData.get("device_name"), DEVICE_NAME_MAX);
  if (!name) return { error: `기기 이름을 1~${DEVICE_NAME_MAX}자로 입력해 주세요.` };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { error: "다시 로그인해 주세요." };

  const { data: me } = await supabase
    .from("members")
    .select("id, household_id")
    .eq("user_id", userId)
    .maybeSingle<{ id: string; household_id: string }>();
  if (!me) return { error: "우리집에 등록되지 않은 계정이에요." };

  const token = generateDeviceToken();
  const { error } = await supabase.from("device_tokens").insert({
    household_id: me.household_id,
    member_id: me.id,
    name,
    token_hash: hashDeviceToken(token),
  });
  if (error) return { error: "발급하지 못했어요. 잠시 후 다시 해 주세요." };

  revalidatePath("/settings");
  return { token, name };
}

export async function revokeDeviceToken(id: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("device_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("id");
  if (error || !data || data.length === 0) return { error: "폐기하지 못했어요. 내 기기인지 확인해 주세요." };
  revalidatePath("/settings");
  return {};
}
