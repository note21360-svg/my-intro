// 설정 화면. 우리집 정보 보기와 닉네임 바꾸기.

import { Suspense } from "react";
import Link from "next/link";
import { signOut, updateMonthlySaving, updateNickname } from "@/app/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { formatWon } from "@/lib/money";
import { NICKNAME_MAX } from "@/lib/nickname";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  saving: { text: "월 저축액은 0원 이상 숫자로 입력해 주세요.", ok: false },
  nickname: { text: `닉네임은 1~${NICKNAME_MAX}자로 입력해 주세요.`, ok: false },
  save: { text: "저장하지 못했어요. 잠시 후 다시 해 주세요.", ok: false },
};

async function Message({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const sp = await searchParams;
  const key = typeof sp.error === "string" ? sp.error : null;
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
    .select("email, display_name, is_income_counted, households(name, monthly_saving)")
    .maybeSingle<{
      email: string;
      display_name: string | null;
      is_income_counted: boolean;
      households: { name: string; monthly_saving: number } | null;
    }>();
  if (!data) return <p className="text-sm text-red-700">우리집에 등록되지 않은 계정이에요.</p>;

  return (
    <div className="space-y-4">
      <dl className="space-y-2 rounded-2xl border border-gray-200 p-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500">우리집</dt>
          <dd className="font-medium">{data.households?.name}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500">수입 집계 대상</dt>
          <dd className="font-medium">{data.is_income_counted ? "예" : "아니오"}</dd>
        </div>
      </dl>
      <form action={updateMonthlySaving} className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <label htmlFor="monthly_saving" className="block text-sm font-medium text-gray-700">
          월 저축액
        </label>
        <div className="relative">
          <input
            id="monthly_saving"
            name="monthly_saving"
            inputMode="numeric"
            autoComplete="off"
            required
            defaultValue={(data.households?.monthly_saving ?? 0).toLocaleString("ko-KR")}
            className="h-12 w-full rounded-xl border border-gray-300 px-3 pr-10 text-right text-base font-semibold tabular-nums"
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">원</span>
        </div>
        <p className="text-xs leading-5 text-gray-500">
          이번 달 예산 = 전달 수입(급여) − 월 저축액. 0원 아래로는 내려가지 않아요.
          <br />
          지금 {formatWon(data.households?.monthly_saving ?? 0)} · 기본값 1,500,000원
        </p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>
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
        <p className="text-xs text-gray-500">화면에 보이는 이름이에요. 구글 계정({data.email})은 바뀌지 않아요.</p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>

      <Link
        href="/check"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        예산 규칙 확인 화면 (임시)
      </Link>
      <form action={signOut}>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl border border-gray-300 text-base font-medium active:bg-gray-100"
        >
          로그아웃
        </button>
      </form>
    </div>
  );
}

export default function SettingsPage(props: PageProps<"/settings">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">설정</h1>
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
