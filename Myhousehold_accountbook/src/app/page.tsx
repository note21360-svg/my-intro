// 1단계 첫 단위: 예산 규칙 확인용 화면.
// 로그인·DB를 붙이기 전, PRD 13장 예시 숫자가 화면에서 맞게 계산되는지 눈으로 확인한다.
// 실제 대시보드가 생기면 이 화면은 대시보드로 바뀐다.

import { toKstDate } from "@/lib/kst";
import { formatWon } from "@/lib/money";
import {
  type IncomeForBudget,
  dailyBudget,
  monthlyBudget,
  weeklyBudget,
} from "@/lib/budget";

const inc = (amount: number, depositDate: string, countAsPrevMonth = false): IncomeForBudget => ({
  amount,
  depositDate,
  countAsPrevMonth,
  countedMember: true,
});

type Check = { title: string; rows: { label: string; value: string; expected: string }[] };

function buildChecks(): Check[] {
  const dec = [inc(4_500_000, "2026-12-24")];
  const jan = monthlyBudget("2027-01", dec);

  const off = monthlyBudget("2027-01", [...dec, inc(500_000, "2027-01-03", false)]);
  const on = monthlyBudget("2027-01", [...dec, inc(500_000, "2027-01-03", true)]);

  const low = monthlyBudget("2027-01", [inc(1_200_000, "2026-12-10")]);

  const spring = [inc(4_600_000, "2027-02-25"), inc(4_000_000, "2027-03-25")];
  const mar = monthlyBudget("2027-03", spring);
  const apr = monthlyBudget("2027-04", spring);
  const crossWeek = weeklyBudget("2027-04-01", (m) => monthlyBudget(m, spring));

  return [
    {
      title: "① 12월 수입 450만 원 → 1월 예산",
      rows: [
        { label: "1월 예산", value: formatWon(jan), expected: "3,000,000원" },
        { label: "1월 하루 예산", value: formatWon(dailyBudget("2027-01", jan)), expected: "96,774원" },
        {
          label: "7일 주 예산",
          value: formatWon(weeklyBudget("2027-01-13", (m) => monthlyBudget(m, dec))),
          expected: "677,419원",
        },
      ],
    },
    {
      title: "② 1월 3일 월급 50만 원, '전달 수입' 스위치",
      rows: [
        { label: "스위치 끔", value: formatWon(off), expected: "3,000,000원" },
        { label: "스위치 켬", value: formatWon(on), expected: "3,500,000원" },
      ],
    },
    {
      title: "③ 전달 수입 120만 원",
      rows: [{ label: "월 예산", value: formatWon(low), expected: "0원" }],
    },
    {
      title: "④ 3/29(월)~4/4(일) 달이 바뀌는 주",
      rows: [
        { label: "3월 하루 예산 (310만÷31)", value: formatWon(dailyBudget("2027-03", mar)), expected: "100,000원" },
        { label: "4월 하루 예산 (250만÷30)", value: formatWon(dailyBudget("2027-04", apr)), expected: "83,333원" },
        { label: "주 예산 (3일+4일)", value: formatWon(crossWeek), expected: "633,333원" },
      ],
    },
    {
      title: "⑤ 밤 23시 50분(한국) 결제 날짜",
      rows: [
        {
          label: "UTC 14:50 = 한국 23:50",
          value: toKstDate(new Date("2027-01-31T14:50:00Z")),
          expected: "2027-01-31",
        },
      ],
    },
  ];
}

export default function Home() {
  const checks = buildChecks();
  const allOk = checks.every((c) => c.rows.every((r) => r.value === r.expected));

  return (
    <main className="px-4 py-6">
      <h1 className="text-2xl font-bold">우리집가계부</h1>
      <p className="mt-1 text-sm text-gray-500">1단계 · 예산 규칙 확인 화면 (임시)</p>

      <div
        className={`mt-5 rounded-2xl px-4 py-4 text-base font-semibold ${
          allOk ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
        }`}
      >
        {allOk ? "✅ PRD 예시 숫자가 모두 맞아요" : "❌ 맞지 않는 숫자가 있어요"}
      </div>

      <ul className="mt-5 space-y-4">
        {checks.map((c) => (
          <li key={c.title} className="rounded-2xl border border-gray-200 p-4">
            <h2 className="text-base font-semibold">{c.title}</h2>
            <dl className="mt-3 space-y-2">
              {c.rows.map((r) => {
                const ok = r.value === r.expected;
                return (
                  <div key={r.label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-sm text-gray-600">{r.label}</dt>
                    <dd className="text-right">
                      <span className="text-lg font-bold tabular-nums">{r.value}</span>
                      <span className={`ml-1 ${ok ? "text-green-600" : "text-red-600"}`}>
                        {ok ? "✓" : `✗ (기대 ${r.expected})`}
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
    </main>
  );
}
