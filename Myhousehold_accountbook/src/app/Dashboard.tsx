// 대시보드 (PRD 8.6). 숫자 계산은 lib/dashboard.ts, 여기서는 DB에서 읽어 보여주기만 한다.

import Link from "next/link";
import { computeDashboard, dashboardRange, donutLabels, donutSlices, donutTiny, type Dashboard, type DonutSlice, type Signal } from "@/lib/dashboard";
import { daysInMonth, isoWeekday, monthOf, parseYmd, todayKst, type YMD } from "@/lib/kst";
import { categoryColor } from "@/lib/categoryColors";
import { formatWon } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { TX_SELECT, toExpenses, toIncomes, type TxRow } from "@/lib/transactions";

const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];
const md = (d: YMD) => {
  const { month, day } = parseYmd(d);
  return `${month}/${day}`;
};

/** 막대. value/max 비율, marker는 적정선(0~1) */
function Bar({ ratio, marker, tone = "gray" }: { ratio: number; marker?: number; tone?: "gray" | "red" }) {
  const w = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-gray-100">
      <div className={`h-full rounded-full ${tone === "red" ? "bg-red-500" : "bg-gray-900"}`} style={{ width: `${w}%` }} />
      {marker !== undefined && marker > 0 && marker < 1 && (
        <div className="absolute top-0 h-full w-0.5 bg-amber-500" style={{ left: `${marker * 100}%` }} />
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className={`tabular-nums ${strong ? "text-base font-bold" : "text-sm font-medium"}`}>{value}</dd>
    </div>
  );
}

export async function DashboardSection({ monthlySaving }: { monthlySaving: number }) {
  const today = todayKst();
  const month = monthOf(today);
  const range = dashboardRange(today);
  const from = range.incomeFrom < range.expenseFrom ? range.incomeFrom : range.expenseFrom;
  const to = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

  const supabase = await createClient();
  const pending = (status: string) =>
    supabase.from("transactions").select("id", { count: "exact", head: true }).eq("status", status);

  const [{ data: rows, error }, { data: members }, unclassified, incomePending, needsReview, failedRaw] = await Promise.all([
    supabase
      .from("transactions")
      .select(TX_SELECT)
      .gte("tx_date", from)
      .lte("tx_date", to)
      .returns<TxRow[]>(),
    supabase.from("members").select("id, is_income_counted").returns<{ id: string; is_income_counted: boolean }[]>(),
    pending("unclassified"),
    pending("income_pending"),
    pending("needs_review"),
    // 해석 실패·원거래 없는 취소 알림도 '확인 필요'
    supabase
      .from("raw_notifications")
      .select("id", { count: "exact", head: true })
      .eq("result", "failed")
      .is("transaction_id", null),
  ]);

  if (error) {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">숫자를 불러오지 못했어요.</p>;
  }

  const counted = new Set((members ?? []).filter((m) => m.is_income_counted).map((m) => m.id));
  const tx = rows ?? [];

  const incomes = toIncomes(tx, counted);
  const expenses = toExpenses(tx);

  const d = computeDashboard(today, incomes, expenses, monthlySaving);
  const waiting = [
    { label: "미분류", count: unclassified.count ?? 0 },
    { label: "수입 확인", count: incomePending.count ?? 0 },
    { label: "확인 필요", count: (needsReview.count ?? 0) + (failedRaw.count ?? 0) },
  ];
  return <DashboardView d={d} today={today} waiting={waiting} />;
}

const DONUT = { w: 360, cx: 170, cy: 135, r: 70, stroke: 26 };
const TINY_SHARE = 0.03; // 3% 미만은 오른쪽 아래 '작은 항목' 상자로
const BOX = { w: 110, head: 17, row: 14, font: 9.5 };

function Donut({ slices, label, total }: { slices: DonutSlice[]; label: string; total: number }) {
  const gap = slices.length > 1 ? 0.6 : 0; // 조각 사이 흰 틈 (둘레 100 기준)
  const outer = DONUT.r + DONUT.stroke / 2;
  const { tiny, rotation } = donutTiny(slices, TINY_SHARE);
  const boxH = tiny.length ? BOX.head + tiny.length * BOX.row : 0;
  // 상자가 길면 차트를 그만큼 아래로 늘린다
  const h = tiny.length ? Math.max(300, DONUT.cy + 62 + boxH + 4) : 270;
  const box = { x: DONUT.w - BOX.w - 2, y: h - boxH - 2 };
  const labels = donutLabels(slices, {
    cx: DONUT.cx,
    cy: DONUT.cy,
    outer,
    gapY: 28,
    minShare: tiny.length ? TINY_SHARE : 0,
    top: 18,
    bottom: h - 18,
    bottomRight: tiny.length ? box.y - 16 : undefined,
    rotation,
  });
  const tinyMid = tiny.length
    ? (Math.min(...tiny.map((t) => t.start)) + Math.max(...tiny.map((t) => t.start + t.share))) / 2 + rotation
    : 0;
  const tinyAng = tinyMid * 2 * Math.PI - Math.PI / 2;
  const tinyEdge = [DONUT.cx + (outer + 2) * Math.cos(tinyAng), DONUT.cy + (outer + 2) * Math.sin(tinyAng)];
  return (
    <div className="mt-2 flex justify-center">
      <svg viewBox={`0 0 ${DONUT.w} ${h}`} className="h-auto w-full max-w-[360px]" role="img" aria-label={`${label} ${formatWon(total)}`}>
        {slices.map((s) => (
          <circle
            key={s.name}
            r={DONUT.r}
            cx={DONUT.cx}
            cy={DONUT.cy}
            fill="none"
            stroke={categoryColor(s.colorIndex)}
            strokeWidth={DONUT.stroke}
            pathLength={100}
            strokeDasharray={`${Math.max(s.share * 100 - gap, 0.2)} 100`}
            strokeDashoffset={-s.start * 100}
            transform={`rotate(${-90 + rotation * 360} ${DONUT.cx} ${DONUT.cy})`}
          >
            <title>{`${s.name} ${formatWon(s.amount)} · ${Math.round(s.share * 100)}%`}</title>
          </circle>
        ))}
        {labels.map((l) => {
          const anchor = l.side === "right" ? "start" : "end";
          const tx = l.end[0] + (l.side === "right" ? 3 : -3);
          return (
            <g key={l.name}>
              <polyline
                points={`${l.edge[0]},${l.edge[1]} ${l.elbow[0]},${l.elbow[1]} ${l.end[0]},${l.end[1]}`}
                fill="none"
                stroke="#9ca3af"
                strokeWidth={1}
              />
              <text x={tx} y={l.end[1] - 2} textAnchor={anchor} fontSize={11} fill="#6b7280">
                {l.name}
              </text>
              <text x={tx} y={l.end[1] + 11} textAnchor={anchor} fontSize={12} fontWeight={700} fill="#111827">
                {formatWon(l.amount)}
              </text>
            </g>
          );
        })}
        {tiny.length > 0 && (
          <g>
            <polyline
              points={`${tinyEdge[0]},${tinyEdge[1]} ${box.x - 6},${box.y + 10} ${box.x},${box.y + 10}`}
              fill="none"
              stroke="#9ca3af"
              strokeWidth={1}
            />
            <rect x={box.x} y={box.y} width={BOX.w} height={boxH} rx={8} fill="#f9fafb" stroke="#e5e7eb" />
            <text x={box.x + 8} y={box.y + 12} fontSize={BOX.font} fontWeight={600} fill="#6b7280">
              작은 항목
            </text>
            {tiny.map((t, i) => {
              const y = box.y + BOX.head + 11 + i * BOX.row;
              return (
                <g key={t.name}>
                  <circle cx={box.x + 11} cy={y - 3.5} r={3} fill={categoryColor(t.colorIndex)} />
                  <text x={box.x + 18} y={y} fontSize={BOX.font} fontWeight={600} fill="#374151">
                    {t.name}
                  </text>
                  <text x={box.x + BOX.w - 7} y={y} textAnchor="end" fontSize={BOX.font} fill="#374151">
                    {formatWon(t.amount)}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        <text x={DONUT.cx} y={DONUT.cy - 6} textAnchor="middle" fontSize={11} fill="#6b7280">
          {label}
        </text>
        <text x={DONUT.cx} y={DONUT.cy + 12} textAnchor="middle" fontSize={14} fontWeight={700} fill="#111827">
          {formatWon(total)}
        </text>
      </svg>
    </div>
  );
}

/** 신호등 동그라미 (이모티콘은 폰마다 모양이 달라 색 동그라미로 그린다) */
function SignalDot({ signal }: { signal: Signal }) {
  if (!signal) return null;
  return (
    <span
      role="img"
      aria-label={signal === "green" ? "예산 안" : "예산 초과"}
      className={`inline-block h-6 w-6 shrink-0 rounded-full shadow-[inset_0_-2px_0_rgba(0,0,0,0.15)] ${signal === "green" ? "bg-green-500" : "bg-red-500"}`}
    />
  );
}

/** 화면 그리기만 한다(미리보기·테스트에서 가짜 숫자로도 쓸 수 있게). */
export function DashboardView({
  d,
  today,
  waiting,
}: {
  d: Dashboard;
  today: YMD;
  waiting: { label: string; count: number }[];
}) {
  const { month: m, day } = parseYmd(today);
  // 예산이 0원이면 빨간색이나 비교 문구를 띄우지 않는다 (PRD 8.5: 경고 없음).
  const hasBudget = d.monthBudget > 0;
  const overPace = hasBudget && d.monthSpent > d.expectedToDate;
  const todayLeft = d.today.budget - d.today.spent;

  return (
    <div className="space-y-4">
      {/* 오늘 */}
      <section className="rounded-2xl border border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">
            {m}월 {day}일 ({WEEKDAY[isoWeekday(today)]})
          </h2>
          <SignalDot signal={d.signals.today} />
        </div>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-sm text-gray-500">오늘 지출</p>
            <p className={`text-3xl font-bold tabular-nums ${d.signals.today === "red" ? "text-red-600" : ""}`}>
              {formatWon(d.today.spent)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-gray-500">오늘 예산</p>
            <p className="text-lg font-bold tabular-nums">{formatWon(d.today.budget)}</p>
          </div>
        </div>
        {d.signals.today && (
          <p className="mt-2.5 text-sm text-gray-500">
            {d.signals.today === "green" ? (
              <>
                오늘 <b className="text-green-700">{formatWon(Math.floor(todayLeft))}</b> 더 쓸 수 있어요
              </>
            ) : (
              <>
                오늘 예산보다 <b className="text-red-600">{formatWon(Math.ceil(-todayLeft))}</b> 더 썼어요
              </>
            )}
          </p>
        )}
      </section>

      {/* 이번 주 */}
      <section className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">
            이번 주{" "}
            <span className="text-[13px] font-normal text-gray-500">
              ({md(d.week.start)} ~ {md(d.week.end)})
            </span>
          </h2>
          <SignalDot signal={d.signals.week} />
        </div>
        <Bar ratio={d.week.budget > 0 ? d.week.spent / d.week.budget : 0} tone={d.signals.week === "red" ? "red" : "gray"} />
        <dl className="space-y-2">
          <Row label="주 지출 / 주 예산" value={`${formatWon(d.week.spent)} / ${formatWon(d.week.budget)}`} />
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-gray-500">잔액</dt>
            <dd className={`text-base font-bold tabular-nums ${d.signals.week === "red" ? "text-red-600" : ""}`}>{formatWon(d.week.left)}</dd>
          </div>
        </dl>
      </section>

      {/* 이번 달 */}
      <section className="space-y-4 rounded-2xl border border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">{m}월</h2>
          <SignalDot signal={d.signals.month} />
        </div>

        <div>
          <p className="text-sm text-gray-500">월 잔액</p>
          <p className={`text-2xl font-bold tabular-nums ${hasBudget && d.balance < 0 ? "text-red-600" : ""}`}>{formatWon(d.balance)}</p>
        </div>

        <div className="space-y-1.5">
          <Bar ratio={d.usageRate ?? 0} marker={d.monthBudget > 0 ? d.expectedToDate / d.monthBudget : undefined} tone={hasBudget && d.balance < 0 ? "red" : "gray"} />
          <div className="flex justify-between text-xs text-gray-500">
            <span>예산 사용률 {d.usageRate === null ? "—" : `${Math.round(d.usageRate * 100)}%`}</span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-0.5 bg-amber-500" /> 적정 사용액
            </span>
          </div>
        </div>

        <dl className="space-y-2 border-t border-gray-100 pt-3">
          <Row label="월 지출 / 월 예산" value={`${formatWon(d.monthSpent)} / ${formatWon(d.monthBudget)}`} strong />
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-gray-500">오늘까지 적정 사용액</dt>
            <dd className="text-sm font-medium tabular-nums">
              {formatWon(d.expectedToDate)}
              {hasBudget && (
                <span className={`ml-1 text-xs font-medium ${overPace ? "text-red-600" : "text-green-700"}`}>
                  ({overPace ? "빨리 쓰는 중" : "아껴 쓰는 중"})
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* 정리 대기: 누르면 저녁 정리 화면. 남은 건은 주황으로, 모두 0건이면 한 줄로 */}
      {waiting.every((w) => w.count === 0) ? (
        <Link href="/review" className="flex items-center justify-between rounded-2xl border border-gray-200 p-4 active:bg-gray-50">
          <h2 className="text-base font-bold">정리 대기</h2>
          <span className="text-sm font-bold text-green-700">✓ 오늘 정리 끝</span>
        </Link>
      ) : (
        <Link href="/review" className="block rounded-2xl border border-gray-200 p-4 active:bg-gray-50">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">정리 대기</h2>
            <span className="text-sm font-medium text-gray-700">오늘 정리 ›</span>
          </div>
          <ul className="mt-3 grid grid-cols-3 gap-2 text-center">
            {waiting.map((w) => (
              <li
                key={w.label}
                className={`rounded-xl py-2 ${w.count > 0 ? "bg-orange-50 ring-1 ring-orange-300" : "bg-gray-50"}`}
              >
                <p className={`text-xl font-bold tabular-nums ${w.count > 0 ? "text-orange-700" : "text-gray-300"}`}>{w.count}</p>
                <p className="text-xs text-gray-500">{w.label}</p>
              </li>
            ))}
          </ul>
        </Link>
      )}

      {/* 대분류별 지출: 도넛 + 금액·비율 목록 */}
      <section className="rounded-2xl border border-gray-200 p-4">
        <h2 className="text-base font-bold">{m}월 대분류별 지출</h2>
        {d.byGroup.length === 0 || d.monthSpent <= 0 ? (
          <p className="mt-2 text-sm text-gray-500">이번 달 지출이 아직 없어요.</p>
        ) : (
          <>
            <Donut slices={donutSlices(d.byGroup)} label={`${m}월 지출`} total={d.monthSpent} />
            <ul className="mt-2">
              {d.byGroup.map((g) => (
                <li key={g.name} className="flex items-center gap-2 border-t border-gray-100 py-1.5 text-sm">
                  <span
                    aria-hidden
                    className="h-3 w-3 shrink-0 rounded"
                    style={{ background: categoryColor(g.colorIndex) }}
                  />
                  <span className="flex-1 truncate">{g.name}</span>
                  <span className="font-semibold tabular-nums">{formatWon(g.amount)}</span>
                  <span className="w-9 text-right text-xs text-gray-500 tabular-nums">
                    {Math.round((g.amount / d.monthSpent) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
