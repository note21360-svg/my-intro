// 받은 원본 알림 (PRD 9장): 수집 주소로 들어온 알림을 최신순으로 보여준다.
// MacroDroid 설정이 맞는지, 알림창에 글자가 어떻게 찍히는지 확인하는 화면.

import Link from "next/link";
import { Suspense } from "react";
import { SetupNeeded } from "@/components/SetupNeeded";
import { kstParts } from "@/lib/kst";
import { parseNotification } from "@/lib/parsers";
import { describeParsed } from "@/lib/parsers/describe";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const SOURCE: Record<string, string> = {
  hyundai_sms: "현대카드 문자",
  hyundai_push: "현대카드 푸시",
  samsung_kakao: "삼성카드 카톡",
  woori_push: "우리카드 푸시",
  kakaobank_push: "카카오뱅크 푸시",
  unknown: "출처 모름",
};

const TONE = {
  ok: "bg-blue-50 text-blue-800",
  ignored: "bg-gray-50 text-gray-500",
  failed: "bg-red-50 text-red-800",
} as const;

const RESULT: Record<string, { label: string; cls: string }> = {
  pending: { label: "해석 전", cls: "bg-gray-100 text-gray-600" },
  success: { label: "성공", cls: "bg-green-50 text-green-700" },
  failed: { label: "실패", cls: "bg-red-50 text-red-700" },
  duplicate: { label: "중복", cls: "bg-amber-50 text-amber-700" },
  ignored: { label: "무시됨", cls: "bg-gray-100 text-gray-500" },
};

type Row = {
  id: string;
  source: string;
  title: string | null;
  body: string | null;
  received_at: string;
  result: string;
};

function when(iso: string): string {
  const p = kstParts(new Date(iso));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.month}/${p.day} ${two(p.hour)}:${two(p.minute)}`;
}

function Preview({ row }: { row: Row }) {
  const d = describeParsed(
    parseNotification(row.source, { title: row.title, body: row.body, receivedAt: new Date(row.received_at) }),
  );
  return (
    <p className={`rounded-lg px-2 py-1.5 text-xs leading-5 ${TONE[d.tone]}`}>
      <span className="font-medium">해석 미리보기</span> · {d.text}
    </p>
  );
}

async function List() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("raw_notifications")
    .select("id, source, title, body, received_at, result")
    .order("received_at", { ascending: false })
    .limit(30)
    .returns<Row[]>();
  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">알림을 불러오지 못했어요.</p>;
  if (!data || data.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">
        아직 받은 알림이 없어요. MacroDroid 설정 후 카드를 한 번 써 보거나, 매크로의 &lsquo;테스트 실행&rsquo;을 눌러 보세요.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {data.map((n) => {
        const r = RESULT[n.result] ?? RESULT.pending;
        return (
          <li key={n.id} className="space-y-1.5 rounded-2xl border border-gray-200 p-3">
            <p className="flex items-center gap-2 text-xs">
              <span className="font-medium text-gray-700">{SOURCE[n.source] ?? n.source}</span>
              <span className="text-gray-400">{when(n.received_at)}</span>
              <span className={`ml-auto rounded-md px-1.5 py-0.5 ${r.cls}`}>{r.label}</span>
            </p>
            {n.title && <p className="text-sm font-semibold break-all">{n.title}</p>}
            {n.body && <p className="text-sm whitespace-pre-wrap break-all text-gray-800">{n.body}</p>}
            <Preview row={n} />
          </li>
        );
      })}
    </ul>
  );
}

export default function NotificationsPage() {
  return (
    <main className="space-y-4 px-4 pt-6 pb-10">
      <div className="flex items-center gap-2">
        <Link href="/settings" className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-xl" aria-label="설정으로">
          ‹
        </Link>
        <h1 className="text-2xl font-bold">받은 알림</h1>
      </div>
      <p className="text-xs leading-5 text-gray-500">
        최근 30건. 원문은 결과와 상관없이 모두 보관해요. &lsquo;해석 미리보기&rsquo;는 해석기가 읽은 결과예요. 아직 거래로 저장하지는 않아요(다음 작업).
      </p>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <List />
      </Suspense>
    </main>
  );
}
