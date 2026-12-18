// 첫 화면: 대시보드(PRD 8.6), 최근 입력, 메뉴.

import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions";
import { DashboardSection } from "./Dashboard";
import { DoneNotice } from "@/components/DoneNotice";
import { SetupNeeded } from "@/components/SetupNeeded";
import { formatWon } from "@/lib/money";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

type RecentRow = {
  id: string;
  kind: "expense" | "income" | "excluded";
  amount: number;
  tx_date: string;
  payment_method: string | null;
  detail: string | null;
  category: { name: string; parent: { name: string } | null } | null;
};

async function RecentList() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select("id, kind, amount, tx_date, payment_method, detail, category:category_id(name, parent:parent_id(name))")
    .order("tx_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5)
    .returns<RecentRow[]>();

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-gray-500">최근 입력 (최신 5건)</h2>
      {!data || data.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">
          아직 입력한 거래가 없어요.
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
          {data.map((t) => (
            <li key={t.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5">
                  {t.category?.parent && (
                    <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">
                      {t.category.parent.name}
                    </span>
                  )}
                  <span className="truncate text-base font-semibold text-gray-900">
                    {t.category ? t.category.name : "미분류"}
                  </span>
                </p>
                <p className="mt-0.5 truncate text-xs text-gray-400">
                  {t.tx_date.slice(5).replace("-", "/")}
                  {t.payment_method ? ` · ${t.payment_method}` : ""}
                  {t.detail ? ` · ${t.detail}` : ""}
                </p>
              </div>
              <p className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : ""}`}>
                {t.kind === "income" ? "+" : ""}
                {formatWon(t.amount)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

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
      <DashboardSection monthlySaving={data.households.monthly_saving} />

      <RecentList />

      <Link
        href="/calendar"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        달력
      </Link>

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
        설정
      </Link>

      <Link
        href="/check"
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-100 text-base font-medium active:bg-gray-200"
      >
        예산 규칙 확인 화면
      </Link>

      <SignOutButton />

      {/* 엄지로 누르기 쉬운 아래 고정 버튼 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 p-4">
        <div className="mx-auto max-w-[430px]">
          <Link
            href="/entry"
            className="flex h-14 w-full items-center justify-center rounded-2xl bg-gray-900 text-lg font-bold text-white active:bg-gray-700"
          >
            + 직접 입력
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <main className="px-4 pt-6 pb-28">
      <h1 className="text-2xl font-bold">우리집가계부</h1>
      <p className="mt-1 mb-5 text-sm text-gray-500">ㅈㅇㅈㅇ</p>
      <Suspense>
        <DoneNotice searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <HomeContent />
      </Suspense>
    </main>
  );
}
