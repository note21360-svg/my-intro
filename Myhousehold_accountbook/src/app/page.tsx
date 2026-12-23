// 첫 화면: 대시보드(PRD 8.6), 최근 입력. 직접 입력한 거래는 눌러서 수정·삭제.

import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions";
import { DashboardSection } from "./Dashboard";
import { titleFont } from "./fonts";
import { DoneNotice } from "@/components/DoneNotice";
import { SetupNeeded } from "@/components/SetupNeeded";
import { relativeDayLabel, todayKst } from "@/lib/kst";
import { TxItem, toDayTx } from "@/components/TxItem";
import { TX_SELECT, type TxRow } from "@/lib/transactions";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/** 최신순 목록을 날짜별로 묶는다 (순서 유지) */
function groupByDate(rows: TxRow[]): { date: string; items: TxRow[] }[] {
  const out: { date: string; items: TxRow[] }[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.date === r.tx_date) last.items.push(r);
    else out.push({ date: r.tx_date, items: [r] });
  }
  return out;
}

async function RecentList() {
  const today = todayKst();
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select(TX_SELECT)
    .order("tx_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5)
    .returns<TxRow[]>();

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-gray-500">최근 거래 (최신 5건)</h2>
        <Link href="/tx" className="px-1 py-2 text-sm font-medium text-gray-700 active:text-gray-400">
          전체 보기 ›
        </Link>
      </div>
      {!data || data.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">
          아직 입력한 거래가 없어요.
        </p>
      ) : (
        <div className="space-y-3">
          {groupByDate(data).map((g) => (
            <div key={g.date}>
              <p className="mb-1.5 px-1 text-xs font-bold text-gray-500">{relativeDayLabel(g.date, today)}</p>
              <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
                {g.items.map((t) => (
                  <TxItem key={t.id} t={toDayTx(t)} compact />
                ))}
              </ul>
            </div>
          ))}
        </div>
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
  const { data: claims } = await supabase.auth.getClaims();
  const { data } = await supabase
    .from("members")
    .select(
      "email, display_name, is_income_counted, households(name, monthly_saving)",
    )
    .eq("user_id", claims?.claims.sub ?? "")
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
    </div>
  );
}

/** 홈 맨 위 오른쪽: 로그인한 사람의 닉네임 (설정 → 닉네임) */
async function Nickname() {
  if (!getPublicSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return null;
  const { data } = await supabase
    .from("members")
    .select("display_name")
    .eq("user_id", userId)
    .maybeSingle<{ display_name: string | null }>();
  if (!data?.display_name) return null;
  return (
    <span className="mt-1 max-w-[40%] truncate rounded-full bg-gray-100 px-3 py-1 text-sm font-semibold text-gray-700">
      {data.display_name}
    </span>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <main className="px-4 pt-6 pb-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className={`${titleFont.className} text-2xl font-bold`}>우리집가계부</h1>
          {/* 직접 쓴 손글씨 'ㅈㅇㅈㅇ' (public/signature.png, 4배 크기로 저장해 선명하게) */}
          <Image src="/signature.png" alt="ㅈㅇㅈㅇ" width={68} height={22} priority className="mt-1.5 mb-5 h-[22px] w-auto" />
        </div>
        <Suspense>
          <Nickname />
        </Suspense>
      </div>
      <Suspense>
        <DoneNotice searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <HomeContent />
      </Suspense>
    </main>
  );
}
