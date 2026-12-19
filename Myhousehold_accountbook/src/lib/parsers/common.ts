// 해석기 공통: 결과 모양, 금액·날짜 읽기, 받은 시각(한국 시간).
// 형식은 PRD 5장 예시와 실기기에서 받은 모양만 따른다 (CLAUDE.md: 추측해서 넓히지 않는다).

import { kstParts, parseYmd, ymd, type YMD } from "../kst.ts";

/** 카드사: sources.ts PROVIDERS의 키 (예: "hyundai") */
export type CardIssuer = string;

export type CardParsed = {
  kind: "card";
  issuer: CardIssuer;
  action: "approve" | "cancel";
  amount: number; // 원, 양수
  date: YMD; // 승인일 (한국 날짜)
  time: string | null; // "HH:MM", 삼성 취소는 시각 없음
  merchant: string;
  installmentMonths: number | null; // null = 일시불
  cardName?: string; // 현대카드: "모빌리티"
};

export type OnnuriParsed = { kind: "onnuri"; issuer: CardIssuer; amount: number };

export type BankParsed = {
  kind: "bank";
  bank: string; // sources.ts PROVIDERS의 키 (예: "kakaobank")
  direction: "in" | "out";
  amount: number;
  date: YMD; // 알림을 받은 날짜
  time: string; // 알림을 받은 시각
  counterparty: string; // 입금: 보낸 사람, 출금: 받는 곳
  accountAlias: string; // 내 계좌 별칭 (예: 입출금통장)
  accountLast4: string;
};

export type IgnoredParsed = { kind: "ignored"; reason: string };
export type FailedParsed = { kind: "failed"; reason: string };

export type Parsed = CardParsed | OnnuriParsed | BankParsed | IgnoredParsed | FailedParsed;

export type RawInput = { title: string | null; body: string | null; receivedAt: Date };

export const fail = (reason: string): FailedParsed => ({ kind: "failed", reason });
export const ignore = (reason: string): IgnoredParsed => ({ kind: "ignored", reason });

/** "214,000" → 214000. 0원, 너무 큰 값, 숫자가 아니면 null */
export function parseAmount(s: string): number | null {
  if (!/^\d{1,3}(,\d{3})*$|^\d+$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isSafeInteger(n) && n > 0 && n <= 10_000_000_000 ? n : null;
}

/** 받은 시각의 한국 날짜·시각 */
export function receivedKst(at: Date): { date: YMD; time: string } {
  const p = kstParts(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return { date: ymd(p.year, p.month, p.day), time: `${two(p.hour)}:${two(p.minute)}` };
}

/**
 * 연도 없는 "MM/DD" → 날짜. 받은 날의 연도를 쓰고, 그 날짜가 받은 날보다 뒤면 전년도 (PRD 5장).
 * 없는 날짜(02/30 등)면 null.
 */
export function resolveMonthDay(mm: string, dd: string, receivedDate: YMD): YMD | null {
  const year = Number(receivedDate.slice(0, 4));
  const m = Number(mm);
  const d = Number(dd);
  const tryYear = (y: number): YMD | null => {
    try {
      const s = ymd(y, m, d);
      parseYmd(s);
      return s;
    } catch {
      return null;
    }
  };
  const same = tryYear(year);
  if (same && same <= receivedDate) return same;
  return tryYear(year - 1);
}

/** "HH:MM" 검사 */
export function validTime(hh: string, mi: string): string | null {
  const h = Number(hh);
  const m = Number(mi);
  return h <= 23 && m <= 59 ? `${hh.padStart(2, "0")}:${mi}` : null;
}

/** 줄 나누기: 실제 알림은 줄바꿈, PRD 예시는 " / " */
export function lines(text: string): string[] {
  return text
    .split(/\r?\n| \/ /)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** 제목과 본문을 합친 글 (출처마다 제목·본문에 나뉘어 오는 방식이 달라서) */
export function joined(input: RawInput): string {
  return [input.title, input.body].filter((s): s is string => Boolean(s && s.trim())).join("\n");
}

/** "일시불" → null, "3개월"/"03개월" → 3. 둘 다 아니면 undefined (해석 실패) */
export function parseInstallment(s: string): number | null | undefined {
  if (/일시불/.test(s)) return null;
  const m = /(\d{1,2})\s*개월/.exec(s);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 60) return Number(m[1]);
  return undefined;
}
