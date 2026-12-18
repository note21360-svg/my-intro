// 설정 화면. 지금은 닉네임만 바꿀 수 있다.

import Link from "next/link";
import { Suspense } from "react";
import { updateNickname } from "@/app/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { NICKNAME_MAX } from "@/lib/nickname";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  saved: { text: "닉네임을 저장했어요.", ok: true },
  nickname: { text: `닉네임은 1~${NICKNAME_MAX}자로 입력해 주세요.`, ok: false },
  save: { text: "저장하지 못했어요. 잠시 후 다시 해 주세요.", ok: false },
};

async function Message({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const sp = await searchParams;
  const key = sp.saved ? "saved" : typeof sp.error === "string" ? sp.error : null;
  const msg = key ? MESSAGES[key] : null;
  if (!msg) return null;
  return (
    <p
      role="status"
      className={`rounded-2xl p-3 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}
    >
      {msg.text}
    </p>
  );
}

async function NicknameForm() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const supabase = await createClient();
  const { data } = await supabase
    .from("members")
    .select("email, display_name")
    .maybeSingle<{ email: string; display_name: string | null }>();
  if (!data) return <p className="text-sm text-red-700">우리집에 등록되지 않은 계정이에요.</p>;

  return (
    <form action={updateNickname} className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <label htmlFor="nickname" className="block text-sm font-medium text-gray-700">
        닉네임
      </label>
      <input
        id="nickname"
        name="nickname"
        defaultValue={data.display_name ?? ""}
        maxLength={NICKNAME_MAX}
        required
        autoComplete="nickname"
        className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
      />
      <p className="text-xs text-gray-500">
        화면에 보이는 이름이에요. 구글 계정({data.email})은 바뀌지 않아요.
      </p>
      <button
        type="submit"
        className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
      >
        저장
      </button>
    </form>
  );
}

export default function SettingsPage(props: PageProps<"/settings">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <Link href="/" className="text-sm text-gray-500">
          ← 홈
        </Link>
        <h1 className="mt-2 text-2xl font-bold">설정</h1>
      </div>
      <Suspense>
        <Message searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <NicknameForm />
      </Suspense>
    </main>
  );
}
