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
import { FitText } from "@/components/FitText";
import { GroupBadge } from "@/components/GroupBadge";
import { MemberAvatar } from "@/components/MemberAvatar";
import { formatWon } from "@/lib/money";
import { txLabel } from "@/lib/transactions";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

type RecentRow = {
  id: string;
  kind: "expense" | "income" | "excluded";
  exclude_reason: string | null;
  status: string;
  amount: number;
  refunded_amount: number;
  tx_date: string;
  source: "auto" | "manual";
  payment_method: string | null;
  counterparty: string | null;
  detail: string | null;
  category: { name: string; parent: { name: string; color_index: number | null } | null } | null;
  member: { display_name: string | null; color_index: number | null } | null;
};

function RecentBody({ t }: { t: RecentRow }) {
  return (
    <>
      <MemberAvatar name={t.member?.display_name ?? null} colorIndex={t.member?.color_index ?? null} />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5">
          {t.category?.parent && (
            <GroupBadge name={t.category.parent.name} colorIndex={t.category.parent.color_index} income={t.kind === "income"} />
          )}
          <span
            className={`truncate ${t.category?.parent ? "text-[13px] font-medium text-gray-700" : "text-base font-semibold text-gray-900"} ${t.status === "cancelled" ? "line-through opacity-50" : ""}`}
          >
            {txLabel({ kind: t.kind, status: t.status, categoryName: t.category?.name ?? null, excludeReason: t.exclude_reason })}
          </span>
          {t.status === "cancelled" && <span className="shrink-0 text-xs text-gray-500">취소됨</span>}
        </p>
        <FitText
          className="mt-0.5 text-gray-400"
          text={[
            t.counterparty,
            t.payment_method,
            t.refunded_amount > 0 ? `환불·정산 −${formatWon(t.refunded_amount)}` : null,
            t.detail,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      </div>
      <p
        className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : t.kind === "excluded" || t.status === "cancelled" ? "text-gray-400" : ""}`}
      >
        {t.kind === "income" ? "+" : ""}
        {formatWon(t.amount - (t.refunded_amount ?? 0))}
      </p>
    </>
  );
}

/** 최신순 목록을 날짜별로 묶는다 (순서 유지) */
function groupByDate(rows: RecentRow[]): { date: string; items: RecentRow[] }[] {
  const out: { date: string; items: RecentRow[] }[] = [];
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
    .select(
      "id, kind, exclude_reason, status, amount, refunded_amount, tx_date, source, payment_method, counterparty, detail, category:category_id(name, parent:parent_id(name, color_index)), member:member_id(display_name, color_index)",
    )
    .order("tx_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5)
    .returns<RecentRow[]>();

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
                  <li key={t.id}>
                    {t.source === "manual" ? (
                      <Link
                        href={`/tx/${t.id}`}
                        aria-label="수정·삭제"
                        className="flex items-center gap-3 p-3 active:bg-gray-50"
                      >
                        <RecentBody t={t} />
                        <span aria-hidden className="w-2 shrink-0 text-gray-300">
                          ›
                        </span>
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 p-3">
                        <RecentBody t={t} />
                        {/* 화살표 자리를 비워 둬서 금액 끝을 맞춘다 */}
                        <span aria-hidden className="invisible w-2 shrink-0">
                          ›
                        </span>
                      </div>
                    )}
                  </li>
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
