// 자동 분류 규칙 (PRD 6장): 종류·처리 이름과 폼 값 검사. 화면과 서버가 같은 규칙을 쓴다.

import { EXCLUDE_REASONS, type ExcludeReason, excludeReasonLabel } from "./review.ts";

export const RULE_PATTERN_MAX = 50;

export const RULE_KINDS = [
  { value: "merchant", label: "가맹점", help: "카드 결제의 가맹점 이름" },
  { value: "receiver", label: "받는 곳", help: "카카오뱅크 출금의 받는 곳" },
  { value: "sender", label: "보낸 사람", help: "카카오뱅크 입금의 보낸 사람" },
] as const;
export type RuleKind = (typeof RULE_KINDS)[number]["value"];
export type RuleAction = "category" | "exclude" | "income" | "not_income";

export type RuleInput = {
  id: string | null; // 있으면 수정
  kind: RuleKind;
  pattern: string;
  action: RuleAction;
  categoryId: string | null;
  reason: ExcludeReason | null;
};

export type RuleError = "kind" | "pattern" | "action" | "category" | "reason";
export const RULE_ERRORS: Record<RuleError, string> = {
  kind: "규칙 종류를 골라 주세요.",
  pattern: `포함할 글자를 1~${RULE_PATTERN_MAX}자로 적어 주세요.`,
  action: "처리 방법을 골라 주세요.",
  category: "소분류까지 골라 주세요.",
  reason: "제외 이유를 골라 주세요.",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 종류마다 고를 수 있는 처리: 보낸 사람은 수입/수입 아님, 나머지는 분류/지출 제외 */
export function actionsFor(kind: RuleKind): RuleAction[] {
  return kind === "sender" ? ["income", "not_income"] : ["category", "exclude"];
}

export function parseRule(get: (k: string) => unknown): { ok: true; value: RuleInput } | { ok: false; error: RuleError } {
  const idRaw = get("id");
  const id = typeof idRaw === "string" && UUID.test(idRaw) ? idRaw : null;
  const kind = get("kind");
  if (!RULE_KINDS.some((k) => k.value === kind)) return { ok: false, error: "kind" };
  const k = kind as RuleKind;

  const p = get("pattern");
  const pattern = typeof p === "string" ? p.replace(/\s+/g, " ").trim() : "";
  if ([...pattern].length < 1 || [...pattern].length > RULE_PATTERN_MAX) return { ok: false, error: "pattern" };

  const action = get("action");
  if (!actionsFor(k).includes(action as RuleAction)) return { ok: false, error: "action" };
  const a = action as RuleAction;

  let categoryId: string | null = null;
  if (a === "category") {
    const c = get("category_id");
    if (typeof c !== "string" || !UUID.test(c)) return { ok: false, error: "category" };
    categoryId = c;
  }
  let reason: ExcludeReason | null = null;
  if (a === "exclude") {
    const r = get("reason");
    if (!EXCLUDE_REASONS.some((x) => x.value === r)) return { ok: false, error: "reason" };
    reason = r as ExcludeReason;
  }
  return { ok: true, value: { id, kind: k, pattern, action: a, categoryId, reason } };
}

/** 목록에 보이는 처리 설명 */
export function ruleActionLabel(r: { action: string; exclude_reason: string | null; categoryLabel: string | null }): string {
  switch (r.action) {
    case "category":
      return r.categoryLabel ?? "(분류 없음)";
    case "exclude":
      return `지출 제외 · ${excludeReasonLabel(r.exclude_reason)}`;
    case "income":
      return "수입(급여)";
    case "not_income":
      return "수입 아님";
    default:
      return r.action;
  }
}

export type RuleLite = { id: string; kind: RuleKind; pattern: string; created_at: string };
export type RuleMatch = { id: string; pattern: string; exact: boolean };

/** 이름에 걸리는 규칙 (DB apply_classify_rules 와 같은 순서: 포함 일치, 긴 글자 먼저, 최신 먼저).
 *  exact: '항상 이렇게' 체크로 만든 규칙처럼 이름 전체(앞 50자)와 같은 규칙 */
export function matchRule(rules: RuleLite[], kind: RuleKind, name: string | null): RuleMatch | null {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return null;
  const hit = rules
    .filter((r) => r.kind === kind && r.pattern && n.includes(r.pattern.toLowerCase()))
    .sort((a, b) => [...b.pattern].length - [...a.pattern].length || b.created_at.localeCompare(a.created_at))[0];
  if (!hit) return null;
  const full = [...(name ?? "").trim()].slice(0, RULE_PATTERN_MAX).join("").toLowerCase();
  return { id: hit.id, pattern: hit.pattern, exact: hit.pattern.toLowerCase() === full };
}
