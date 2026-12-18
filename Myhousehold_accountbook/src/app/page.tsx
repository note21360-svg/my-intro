// 첫 화면. 지금은 로그인·우리집 확인용이고, 대시보드 단위에서 대시보드로 바뀐다.

import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { formatWon } from "@/lib/money";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

type MemberRow = {
  email: string;
  display_name: string | null;
  is_income_counted: boolean;
  households: { name: string; monthly_saving: number } | null;
};

function SignOutButton() {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="h-12 w-full rounded-2xl border border-gray-300 text-base font-medium active:bg-gray-100"
      >
        로그아웃
      </button>
    </form>
  );
}

async function HomeContent() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const supabase = await createClient();
  const { data } = await supabase
    .from("members")
    .select("email, display_name, is_income_counted, households(name, monthly_saving)")
    .maybeSingle<MemberRow>();

  if (!data || !data.households) {
    return (
      <div className="space-y-4">
        <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">
          우리집에 등록되지 않은 계정이에요.
        </p>
        <SignOutButton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 p-4">
        <p className="text-sm text-gray-500">우리집</p>
        <p className="text-xl font-bold">{data.households.name}</p>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600">닉네임</dt>
            <dd className="truncate">{data.display_name ?? data.email}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600">월 저축액</dt>
            <dd className="font-semibold tabular-nums">{formatWon(data.households.monthly_saving)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600">수입 집계 대상</dt>
            <dd>{data.is_income_counted ? "예" : "아니오"}</dd>
          </div>
        </dl>
      </div>

      <Link
        href="/categories"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        분류 목록
      </Link>

      <Link
        href="/settings"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        설정 (닉네임)
      </Link>

      <Link
        href="/check"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        예산 규칙 확인 화면
      </Link>

      <SignOutButton />
    </div>
  );
}

export default function Home() {
  return (
    <main className="px-4 py-6">
      <h1 className="text-2xl font-bold">우리집가계부</h1>
      <p className="mt-1 mb-5 text-sm text-gray-500">ㅈㅇㅈㅇ</p>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <HomeContent />
      </Suspense>
    </main>
  );
}
