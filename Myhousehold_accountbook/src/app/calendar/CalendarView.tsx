"use client";

// 달력 화면. 날짜를 누르면 아래에 그날 거래 목록이 열린다(서버 왕복 없이 바로).

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { CalendarDay, CalendarMonth } from "@/lib/calendar";
import { formatWon, formatWonShort } from "@/lib/money";
import { isoWeekday, parseYmd, type YMD } from "@/lib/kst";

export type DayTx = {
  id: string;
  kind: "expense" | "income" | "excluded";
  status: string;
  amount: number;
  paymentMethod: string | null;
  detail: string | null;
  memo: string | null;
  group: string | null;
  category: string | null;
  prevMonth: boolean;
  manual: boolean; // 직접 입력한 거래만 여기서 고친다
};

/** 누를 수 있으면 링크, 아니면 그냥 줄 */
function Wrap({ href, children }: { href: string | null; children: ReactNode }) {
  const cls = "flex min-h-14 items-center gap-3 p-3";
  return href ? (
    <Link href={href} className={`${cls} active:bg-gray-50`}>
      {children}
    </Link>
  ) : (
    <div className={cls}>{children}</div>
  );
}

const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];

// 하루 예산 대비 색 진하기 (0: 없음 → 4: 1.5배 이상)
const LEVEL_BG: Record<CalendarDay["level"], string> = {
  0: "bg-white",
  1: "bg-orange-50",
  2: "bg-orange-100",
  3: "bg-orange-300",
  4: "bg-orange-500 text-white",
};

function DayCell({
  day,
  today,
  selected,
  onSelect,
}: {
  day: CalendarDay;
  today: YMD;
  selected: boolean;
  onSelect: () => void;
}) {
  const { day: n } = parseYmd(day.date);
  const isToday = day.date === today;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${parseYmd(day.date).month}월 ${n}일 지출 ${formatWon(day.spent)}`}
      className={`flex h-14 flex-col items-stretch justify-between rounded-lg px-1 py-1 text-left ${LEVEL_BG[day.level]} ${
        day.inMonth ? "" : "opacity-40"
      } ${selected ? "ring-2 ring-gray-900" : isToday ? "ring-1 ring-gray-400" : ""}`}
    >
      <span className={`text-xs ${isToday ? "font-bold" : ""}`}>{n}</span>
      <span className="truncate text-right text-[11px] font-semibold tabular-nums">
        {day.spent > 0 ? formatWonShort(day.spent) : ""}
      </span>
    </button>
  );
}

function TxItem({ t }: { t: DayTx }) {
  const editable = t.kind !== "excluded" && t.manual;
  const cancelled = t.status === "cancelled";
  const label =
    t.kind === "excluded" ? "지출 제외" : t.status === "needs_review" ? "확인 필요" : (t.category ?? "미분류");
  return (
    <li className={cancelled ? "opacity-50" : ""}>
      <Wrap href={editable ? `/tx/${t.id}` : null}>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5">
            {t.group && (
              <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">{t.group}</span>
            )}
            <span className={`truncate text-base font-semibold text-gray-900 ${cancelled ? "line-through" : ""}`}>
              {label}
            </span>
            {cancelled && <span className="shrink-0 text-xs text-gray-500">취소됨</span>}
          </p>
          <p className="mt-0.5 truncate text-xs text-gray-400">
            {[t.paymentMethod, t.kind === "income" && t.prevMonth ? "전달 수입" : null, t.detail, t.memo]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <p
          className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : t.kind === "excluded" ? "text-gray-400" : ""}`}
        >
          {t.kind === "income" ? "+" : ""}
          {formatWon(t.amount)}
        </p>
        {editable && (
          <span className="shrink-0 text-gray-300" aria-hidden>
            ›
          </span>
        )}
      </Wrap>
    </li>
  );
}

export function CalendarView({
  cal,
  byDate,
  today,
  prevHref,
  nextHref,
  thisMonthHref,
  initialSelected,
}: {
  cal: CalendarMonth;
  byDate: Record<YMD, DayTx[]>;
  today: YMD;
  prevHref: string;
  nextHref: string;
  thisMonthHref: string | null;
  initialSelected: YMD | null;
}) {
  const [y, m] = cal.month.split("-").map(Number);
  const initial = initialSelected ?? (today.startsWith(cal.month) ? today : null);
  const [selected, setSelected] = useState<YMD | null>(initial);
  const list = selected ? (byDate[selected] ?? []) : [];
  const selectedDay = cal.weeks.flatMap((w) => w.days).find((d) => d.date === selected);
  const nav = "flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-lg active:bg-gray-200";

  return (
    <div className="space-y-3">
      {/* 월 이동 */}
      <div className="flex items-center gap-2">
        <Link href={prevHref} className={nav} aria-label="이전 달">
          ‹
        </Link>
        <h1 className="flex-1 text-center text-xl font-bold">
          {y}년 {m}월
        </h1>
        <Link href={nextHref} className={nav} aria-label="다음 달">
          ›
        </Link>
      </div>
      {thisMonthHref && (
        <div className="text-center">
          <Link href={thisMonthHref} className="text-sm text-gray-500 underline">
            이번 달로
          </Link>
        </div>
      )}

      {/* 월 합계 */}
      <div className="flex items-baseline justify-between rounded-2xl bg-gray-50 px-4 py-3">
        <span className="text-sm text-gray-500">월 합계</span>
        <span className="tabular-nums">
          <b className="text-lg">{formatWon(cal.monthSpent)}</b>
          <span className="ml-1 text-sm text-gray-500">/ 예산 {formatWon(cal.monthBudget)}</span>
        </span>
      </div>

      {/* 달력 */}
      <div className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)] gap-1">
        {WEEKDAY.slice(1).map((w, i) => (
          <div
            key={w}
            className={`py-1 text-center text-xs font-medium ${i === 5 ? "text-blue-600" : i === 6 ? "text-red-600" : "text-gray-500"}`}
          >
            {w}
          </div>
        ))}
        <div className="py-1 text-center text-xs font-medium text-gray-500">주</div>

        {cal.weeks.map((week) => {
          const over = week.budget > 0 && week.spent > week.budget;
          return [
            ...week.days.map((d) => (
              <DayCell
                key={d.date}
                day={d}
                today={today}
                selected={selected === d.date}
                onSelect={() => setSelected(d.date)}
              />
            )),
            <div
              key={`${week.days[0].date}-w`}
              className="flex h-14 flex-col items-end justify-center rounded-lg bg-gray-50 px-1 text-right tabular-nums"
              aria-label={`주 지출 ${formatWon(week.spent)}, 주 예산 ${formatWon(week.budget)}`}
            >
              <span className={`text-[11px] font-bold ${over ? "text-red-600" : ""}`}>
                {formatWonShort(week.spent)}
              </span>
              <span className="text-[10px] text-gray-400">/{formatWonShort(week.budget)}</span>
            </div>,
          ];
        })}
      </div>

      {/* 색 설명 */}
      <div className="flex items-center justify-end gap-1 text-[11px] text-gray-500">
        <span>하루 예산 대비</span>
        {([1, 2, 3, 4] as const).map((l) => (
          <span key={l} className={`h-3 w-4 rounded ${LEVEL_BG[l]}`} />
        ))}
        <span>많이 씀</span>
      </div>

      {/* 날짜를 누르면 그날 거래 */}
      {selected ? (
        <section className="space-y-2 pt-2">
          <div className="space-y-0.5">
            <h2 className="text-lg font-bold">
              {parseYmd(selected).month}월 {parseYmd(selected).day}일 ({WEEKDAY[isoWeekday(selected)]})
            </h2>
            <p className="text-sm tabular-nums text-gray-500">
              지출 <b className="text-gray-900">{formatWon(selectedDay?.spent ?? 0)}</b>
              {selectedDay && selectedDay.daily > 0 && <> / 하루 예산 {formatWon(selectedDay.daily)}</>}
            </p>
          </div>
          {list.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">
              이 날은 거래가 없어요.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
              {list.map((t) => (
                <TxItem key={t.id} t={t} />
              ))}
            </ul>
          )}
          <Link
            href={`/entry?date=${selected}`}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-gray-900 text-base font-bold text-white active:bg-gray-700"
          >
            + 이 날짜에 직접 입력
          </Link>
          {list.length > 0 && <p className="text-xs text-gray-400">거래를 누르면 고치거나 지울 수 있어요.</p>}
        </section>
      ) : (
        <p className="pt-2 text-center text-sm text-gray-500">날짜를 누르면 그날 거래가 보여요.</p>
      )}
    </div>
  );
}
