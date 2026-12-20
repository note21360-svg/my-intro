/**
 * 한국 시간(Asia/Seoul) 날짜 계산 — 앱 전체에서 날짜·주·월 경계는 이 파일만 쓴다.
 *
 * 표기 약속
 * - 날짜(YMD): "2027-01-03" 같은 문자열. 시각·시간대 정보가 없는 '달력상의 날짜'다.
 * - 월(YM):    "2027-01" 같은 문자열.
 * - 순간(Date): 실제 시각. 서버 시간(UTC)과 상관없이 toKstDate()로 한국 날짜를 얻는다.
 */

export type YMD = string; // "YYYY-MM-DD"
export type YM = string; // "YYYY-MM"

const SEOUL = "Asia/Seoul";

const kstPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SEOUL,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 순간(Date)을 한국 시간 기준의 날짜·시각 조각으로 나눈다. */
export function kstParts(instant: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = Object.fromEntries(
    kstPartsFormatter.formatToParts(instant).map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** 순간(Date)이 한국 시간으로 며칠인지. 예: UTC 14:50 → 한국 23:50 → 같은 날. */
export function toKstDate(instant: Date): YMD {
  const p = kstParts(instant);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** 지금 한국 날짜. */
export function todayKst(now: Date = new Date()): YMD {
  return toKstDate(now);
}

/** 날짜를 숫자로 나눈다. 형식이 틀리면 오류를 낸다. */
export function parseYmd(date: YMD): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`날짜 형식이 아닙니다: ${date}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(ym(year, month))) {
    throw new Error(`없는 날짜입니다: ${date}`);
  }
  return { year, month, day };
}

export function ymd(year: number, month: number, day: number): YMD {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function ym(year: number, month: number): YM {
  return `${year}-${pad2(month)}`;
}

function parseYm(month: YM): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) {
    throw new Error(`월 형식이 아닙니다: ${month}`);
  }
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** 날짜가 속한 달. "2027-01-03" → "2027-01" */
export function monthOf(date: YMD): YM {
  parseYmd(date);
  return date.slice(0, 7);
}

/** 그 달의 일수. 윤년 포함. */
export function daysInMonth(month: YM): number {
  const { year, month: m } = parseYm(month);
  // 달력 계산만 하므로 UTC 기준 Date를 써도 시간대 영향이 없다.
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

/** n개월 앞뒤의 달. */
export function addMonths(month: YM, n: number): YM {
  const { year, month: m } = parseYm(month);
  const index = year * 12 + (m - 1) + n;
  return ym(Math.floor(index / 12), (index % 12) + 1);
}

/** 전달. "2027-01" → "2026-12" */
export function prevMonth(month: YM): YM {
  return addMonths(month, -1);
}

/** n일 앞뒤의 날짜. */
export function addDays(date: YMD, n: number): YMD {
  const { year, month, day } = parseYmd(date);
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 요일. 월요일=1 … 일요일=7 */
export function isoWeekday(date: YMD): number {
  const { year, month, day } = parseYmd(date);
  const w = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 일=0
  return w === 0 ? 7 : w;
}

/** 그 날짜가 속한 주의 월요일. 주는 월요일에 시작한다. */
export function weekStart(date: YMD): YMD {
  return addDays(date, 1 - isoWeekday(date));
}

/** 그 날짜가 속한 주의 7일(월~일). */
export function weekDates(date: YMD): YMD[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** 그 달의 모든 날짜. */
export function monthDates(month: YM): YMD[] {
  const { year, month: m } = parseYm(month);
  return Array.from({ length: daysInMonth(month) }, (_, i) => ymd(year, m, i + 1));
}

/** 그 달 1일부터 오늘까지 지난 일수(오늘 포함). 다른 달이면 0 또는 그 달 일수. */
export function elapsedDaysInMonth(month: YM, today: YMD): number {
  const tm = monthOf(today);
  if (tm < month) return 0;
  if (tm > month) return daysInMonth(month);
  return parseYmd(today).day;
}

const WEEKDAY_KO = ["", "월", "화", "수", "목", "금", "토", "일"];

/** 목록 머리줄용 날짜 이름: 오늘 / 어제 / 12/18 (금) */
export function relativeDayLabel(date: YMD, today: YMD): string {
  if (date === today) return "오늘";
  if (date === addDays(today, -1)) return "어제";
  const { month, day } = parseYmd(date);
  return `${month}/${day} (${WEEKDAY_KO[isoWeekday(date)]})`;
}
