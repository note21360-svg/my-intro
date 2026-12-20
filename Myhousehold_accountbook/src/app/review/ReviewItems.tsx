"use client";

// 저녁 정리 항목 (PRD 8.3). 한 번에 한 항목만 펼쳐서 칩으로 고른다.

import Link from "next/link";
import { useActionState, useState } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { shouldAskPrevMonth } from "@/lib/budget";
import { DETAIL_MAX, MEMO_MAX } from "@/lib/entry";
import type { LinkCandidate } from "@/lib/linkCandidates";
import { formatWon } from "@/lib/money";
import type { RuleMatch } from "@/lib/rules";
import { addDays } from "@/lib/kst";
import { EXCLUDE_REASONS, LINK_LOOKBACK_DAYS, canLink } from "@/lib/review";
import { ignoreNotification, reviewDeposit, reviewTx, type ReviewState } from "./actions";

export type ReviewTx = {
  id: string;
  kind: "expense" | "income";
  status: "unclassified" | "income_pending" | "needs_review";
  amount: number;
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM
  counterparty: string | null;
  paymentMethod: string | null;
  account: string | null;
  // 분류 탭 '거래 분류'에서만 쓰는 값
  label?: string | null; // 지금 분류 (예: '식비 › 외식', '지출 제외 · 카드대금')
  detail?: string | null;
  memo?: string | null;
  reopen?: boolean; // 이미 정리한 거래 → 저장할 때 먼저 되돌린다
  linkedId?: string | null; // 지금 연결된 지출 (환불·정산)
  href?: string | null; // 직접 입력 거래: 수정 화면으로
  locked?: boolean; // 취소된 거래: 고칠 수 없음
  rule?: RuleMatch | null; // 이 이름에 걸리는 자동 분류 규칙
  preset?: Preset; // 거래 분류: 지금 분류를 미리 골라 둔다
};

export type DepositType = "salary" | "refund" | "settlement" | "interest" | "other";
export type Preset = {
  categoryId?: string | null; // 지출 소분류
  reason?: string | null; // 지출 제외 사유
  depositType?: DepositType | null;
  prevMonth?: boolean;
};

export type ReviewRaw = {
  id: string;
  source: string; // 화면용 이름
  when: string;
  title: string | null;
  body: string | null;
  note: string | null;
};

const chip = (on: boolean) =>
  `min-h-11 rounded-full px-4 text-sm font-medium ${on ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-800 active:bg-gray-200"}`;
const input = "h-11 w-full rounded-xl border border-gray-300 px-3 text-base";
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const START: ReviewState = { error: null, doneId: null };

function Summary({ t }: { t: ReviewTx }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-gray-900">{t.counterparty ?? "(이름 없음)"}</p>
        <p className="mt-0.5 truncate text-xs text-gray-400">
          {[`${md(t.date)}${t.time ? ` ${t.time}` : ""}`, t.paymentMethod, t.account].filter(Boolean).join(" · ")}
        </p>
        {t.label && <p className="mt-0.5 truncate text-xs font-medium text-gray-600">{t.label}</p>}
      </div>
      <p className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : ""}`}>
        {t.kind === "income" ? "+" : ""}
        {formatWon(t.amount)}
      </p>
    </div>
  );
}

function TextInputs({ t }: { t?: ReviewTx }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <input name="detail" maxLength={DETAIL_MAX} placeholder="세부사항" defaultValue={t?.detail ?? ""} className={input} />
      <input name="memo" maxLength={MEMO_MAX} placeholder="비고" defaultValue={t?.memo ?? ""} className={input} />
    </div>
  );
}

function ReopenInput({ t }: { t: ReviewTx }) {
  return t.reopen ? <input type="hidden" name="reopen" value="1" /> : null;
}

/** '앞으로 이 이름은 항상 이렇게' (PRD 6장)
 *  - 이름 전체로 만든 규칙이 있으면: 켜져 있고, 끄고 저장하면 그 규칙을 지운다.
 *  - 이름 일부(예: '삼성카드')로 걸리는 규칙이 있으면: 그 규칙을 알려 주고, 켜면 이 이름 전체로 새 규칙을 만든다.
 *  - 규칙이 없으면: 오늘 정리에서는 켬, 다시 분류할 때는 끔. */
function Remember({ t }: { t: ReviewTx }) {
  const name = t.counterparty;
  if (!name) return null;
  const rule = t.rule ?? null;
  const defaultOn = rule ? rule.exact : !t.reopen;
  return (
    <div className="space-y-1">
      <label className="flex min-h-11 items-center gap-3 rounded-xl bg-gray-50 px-3">
        <input type="checkbox" name="remember" defaultChecked={defaultOn} className="h-5 w-5 shrink-0 accent-gray-900" />
        <span className="min-w-0 text-sm text-gray-700">
          앞으로 <span className="font-semibold">&lsquo;{name}&rsquo;</span>은(는) 항상 이렇게
        </span>
      </label>
      {rule?.exact && (
        <>
          <input type="hidden" name="forget_rule" value={rule.id} />
          <p className="px-1 text-xs text-gray-500">지금 이 이름으로 자동 분류 중이에요. 체크를 끄고 저장하면 규칙을 지워요.</p>
        </>
      )}
      {rule && !rule.exact && (
        <p className="px-1 text-xs text-gray-500">
          지금은 &lsquo;{rule.pattern}&rsquo; 규칙으로 자동 분류돼요. 그 규칙은 설정 › 자동 분류 규칙에서 고칠 수 있어요.
        </p>
      )}
    </div>
  );
}

function ErrorText({ state }: { state: ReviewState }) {
  return state.error ? (
    <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-800">
      {state.error}
    </p>
  ) : null;
}

/** 지출 (미분류 또는 확인 필요): 분류 지정 / 지출 제외 / (확인 필요만) 무시 */
function ExpensePanel({ t, groups }: { t: ReviewTx; groups: PickGroup[] }) {
  const [state, action, pending] = useActionState(reviewTx, START);
  const presetCat = t.preset?.categoryId ?? null;
  const presetReason = EXCLUDE_REASONS.some((r) => r.value === t.preset?.reason) ? (t.preset?.reason ?? null) : null;
  const presetGroup = presetCat ? (groups.find((g) => g.children.some((c) => c.id === presetCat))?.id ?? null) : null;
  const [groupId, setGroupId] = useState<string | null>(presetGroup);
  const [categoryId, setCategoryId] = useState<string | null>(presetGroup ? presetCat : null);
  const [mode, setMode] = useState<"classify" | "exclude">(presetReason ? "exclude" : "classify");
  const [reason, setReason] = useState<string | null>(presetReason);
  const group = groups.find((g) => g.id === groupId) ?? null;

  return (
    <form action={action} className="space-y-3 border-t border-gray-100 p-3">
      <input type="hidden" name="id" value={t.id} />
      <ReopenInput t={t} />
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-gray-100 p-1">
        {(["classify", "exclude"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`h-10 rounded-xl text-sm font-medium ${mode === m ? "bg-white shadow-sm" : "text-gray-500"}`}
          >
            {m === "classify" ? "분류 지정" : "지출 제외"}
          </button>
        ))}
      </div>

      {mode === "classify" ? (
        <>
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setGroupId(g.id);
                  setCategoryId(g.children.length === 1 ? g.children[0].id : null);
                }}
                className={chip(groupId === g.id)}
              >
                {g.name}
                {g.temporary && <span className="ml-1 text-xs opacity-70">(임시)</span>}
              </button>
            ))}
          </div>
          {group && (
            <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-50 p-2">
              {group.children.map((c) => (
                <button key={c.id} type="button" onClick={() => setCategoryId(c.id)} className={chip(categoryId === c.id)}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <input type="hidden" name="category_id" value={categoryId ?? ""} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {EXCLUDE_REASONS.map((r) => (
              <button key={r.value} type="button" onClick={() => setReason(r.value)} className={chip(reason === r.value)}>
                {r.label}
              </button>
            ))}
          </div>
          <input type="hidden" name="reason" value={reason ?? ""} />
        </>
      )}

      <TextInputs t={t} />
      <Remember t={t} />
      <ErrorText state={state} />
      <div className="flex gap-2">
        {t.status === "needs_review" && (
          <button
            type="submit"
            name="action"
            value="ignore"
            disabled={pending}
            className="h-12 shrink-0 rounded-2xl border border-gray-300 px-4 text-sm font-medium text-gray-600 active:bg-gray-50 disabled:opacity-50"
          >
            무시
          </button>
        )}
        <button
          type="submit"
          name="action"
          value={mode}
          disabled={pending || (mode === "classify" ? !categoryId : !reason)}
          className="h-12 flex-1 rounded-2xl bg-gray-900 text-base font-bold text-white active:bg-gray-700 disabled:opacity-40"
        >
          {pending ? "저장 중…" : mode === "classify" ? "분류 저장" : "지출 제외로 저장"}
        </button>
      </div>
    </form>
  );
}

export type { LinkCandidate };

const DEPOSIT_TYPES: { value: DepositType; label: string }[] = [
  { value: "salary", label: "급여" },
  { value: "refund", label: "환불" },
  { value: "settlement", label: "정산" },
  { value: "interest", label: "이자" },
  { value: "other", label: "기타" },
];

const primaryBtn =
  "h-12 w-full rounded-2xl bg-gray-900 text-base font-bold text-white active:bg-gray-700 disabled:opacity-40";
const secondaryBtn =
  "h-12 w-full rounded-2xl border border-gray-300 text-base font-medium text-gray-700 active:bg-gray-50 disabled:opacity-50";

/** 환불·정산: 줄일 지출 고르기 (입금일 이전 90일, 남은 금액 ≥ 입금액) */
function LinkPicker({
  t,
  links,
  linkId,
  setLinkId,
}: {
  t: ReviewTx;
  links: LinkCandidate[];
  linkId: string | null;
  setLinkId: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const from = addDays(t.date, -LINK_LOOKBACK_DAYS);
  // 다시 분류하는 입금이 지금 줄이고 있는 지출은, 그 몫을 돌려놓고 본다
  const adjusted = links.map((e) => (e.id === t.linkedId ? { ...e, refunded: Math.max(0, e.refunded - t.amount) } : e));
  const ok = adjusted.filter((e) => canLink(e, t, from));
  const shown = ok.filter((e) => !q.trim() || `${e.name} ${e.category ?? ""}`.includes(q.trim()));
  if (ok.length === 0) {
    return (
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        줄일 수 있는 지출이 없어요 (입금일 전 {LINK_LOOKBACK_DAYS}일 안, 남은 금액이 {formatWon(t.amount)} 이상). &lsquo;기타&rsquo;로 처리해
        주세요.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="가맹점·분류로 찾기" className={input} />
      <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
        {shown.map((e) => {
          const left = e.amount - e.refunded;
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => setLinkId(e.id)}
                aria-pressed={linkId === e.id}
                className={`flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left ${linkId === e.id ? "bg-gray-900 text-white" : "active:bg-gray-50"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{e.name}</span>
                  <span className={`block truncate text-xs ${linkId === e.id ? "text-gray-300" : "text-gray-400"}`}>
                    {[`${md(e.date)}${e.time ? ` ${e.time}` : ""}`, e.category, e.refunded > 0 ? `이미 −${formatWon(e.refunded)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatWon(left)} → {formatWon(left - t.amount)}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-3 text-sm text-gray-500">찾는 지출이 없어요.</li>}
      </ul>
    </div>
  );
}

/** 입금: 급여 / 환불 / 정산 / 이자 / 기타 (PRD 8.4). 보낸 사람 규칙은 여기서 만들지 않는다. */
function IncomePanel({ t, links }: { t: ReviewTx; links: LinkCandidate[] }) {
  const [state, action, pending] = useActionState(reviewDeposit, START);
  const [type, setType] = useState<DepositType | null>(t.preset?.depositType ?? null);
  const [prev, setPrev] = useState(t.preset?.prevMonth ?? false);
  const [linkId, setLinkId] = useState<string | null>(
    t.preset?.depositType === "refund" || t.preset?.depositType === "settlement" ? (t.linkedId ?? null) : null,
  );
  return (
    <form action={action} className="space-y-3 border-t border-gray-100 p-3">
      <input type="hidden" name="id" value={t.id} />
      <ReopenInput t={t} />
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-gray-100 p-1">
        {DEPOSIT_TYPES.map((d) => (
          <button
            key={d.value}
            type="button"
            onClick={() => {
              setType(d.value);
              setLinkId(d.value === t.preset?.depositType ? (t.linkedId ?? null) : null);
            }}
            className={`h-10 rounded-xl text-sm font-medium ${type === d.value ? "bg-white shadow-sm" : "text-gray-500"}`}
          >
            {d.label}
          </button>
        ))}
      </div>

      {type === null && <p className="text-sm text-gray-500">어떤 입금인지 골라 주세요.</p>}

      {type === "salary" && (
        <>
          {shouldAskPrevMonth(t.date) && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">1~5일에 들어온 입금이에요. 전달 급여인가요?</p>
          )}
          <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-gray-200 px-3">
            <span className="text-sm">전달 수입으로 처리</span>
            <input
              type="checkbox"
              name="prev_month"
              checked={prev}
              onChange={(e) => setPrev(e.target.checked)}
              className="h-6 w-6 accent-gray-900"
            />
          </label>
        </>
      )}

      {(type === "refund" || type === "settlement") && (
        <>
          <p className="text-xs text-gray-500">고른 지출이 원래 날짜에서 입금액만큼 줄어요.</p>
          <LinkPicker t={t} links={links} linkId={linkId} setLinkId={setLinkId} />
          <input type="hidden" name="link_id" value={linkId ?? ""} />
        </>
      )}

      {type === "interest" && <p className="text-sm text-gray-600">이자는 수입·지출에 넣지 않고 기록만 남겨요.</p>}
      {type === "other" && (
        <p className="text-sm text-gray-600">
          무시하면 기록만 남아요. 수입으로 기록하면 수입에는 보이지만 예산 계산(급여 기준)에는 넣지 않아요.
        </p>
      )}

      {type !== null && <TextInputs t={t} />}
      <ErrorText state={state} />

      {type === "salary" && (
        <button type="submit" name="action" value="salary" disabled={pending} className={primaryBtn}>
          {pending ? "저장 중…" : "급여로 확정"}
        </button>
      )}
      {(type === "refund" || type === "settlement") && (
        <button type="submit" name="action" value={type} disabled={pending || !linkId} className={primaryBtn}>
          {pending ? "저장 중…" : `${type === "refund" ? "환불" : "정산"}으로 지출 줄이기`}
        </button>
      )}
      {type === "interest" && (
        <button type="submit" name="action" value="interest" disabled={pending} className={primaryBtn}>
          {pending ? "저장 중…" : "이자로 저장 (무시)"}
        </button>
      )}
      {type === "other" && (
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" name="action" value="other_ignore" disabled={pending} className={secondaryBtn}>
            무시
          </button>
          <button type="submit" name="action" value="other_income" disabled={pending} className={primaryBtn}>
            수입으로 기록
          </button>
        </div>
      )}
    </form>
  );
}

export function TxReviewList({
  items,
  groups,
  links = [],
}: {
  items: ReviewTx[];
  groups: PickGroup[];
  links?: LinkCandidate[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
      {items.map((t) => (
        <li key={t.id}>
          {t.href ? (
            <Link href={t.href} className="flex min-h-14 w-full items-center gap-2 p-3 active:bg-gray-50">
              <Summary t={t} />
              <span aria-hidden className="shrink-0 text-gray-300">
                ›
              </span>
            </Link>
          ) : t.locked ? (
            <div className="flex min-h-14 w-full items-center gap-2 p-3 opacity-50">
              <Summary t={t} />
            </div>
          ) : (
          <button
            type="button"
            onClick={() => setOpen(open === t.id ? null : t.id)}
            aria-expanded={open === t.id}
            className="flex min-h-14 w-full items-center gap-2 p-3 text-left active:bg-gray-50"
          >
            <Summary t={t} />
            <span aria-hidden className="shrink-0 text-gray-300">
              {open === t.id ? "▴" : "▾"}
            </span>
          </button>
          )}
          {open === t.id && (t.kind === "income" ? <IncomePanel t={t} links={links} /> : <ExpensePanel t={t} groups={groups} />)}
        </li>
      ))}
    </ul>
  );
}

function RawItem({ r }: { r: ReviewRaw }) {
  const [state, action, pending] = useActionState(ignoreNotification, START);
  return (
    <li className="space-y-2 p-3">
      <p className="flex items-center gap-2 text-xs">
        <span className="font-medium text-gray-700">{r.source}</span>
        <span className="text-gray-400">{r.when}</span>
      </p>
      {r.title && <p className="text-sm font-semibold break-all">{r.title}</p>}
      {r.body && <p className="text-sm whitespace-pre-wrap break-all text-gray-800">{r.body}</p>}
      {r.note && <p className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-800">{r.note}</p>}
      <ErrorText state={state} />
      <form action={action} className="grid grid-cols-2 gap-2">
        <input type="hidden" name="id" value={r.id} />
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-2xl border border-gray-300 text-base font-medium text-gray-600 active:bg-gray-50 disabled:opacity-50"
        >
          무시
        </button>
        <Link
          href={`/entry?raw=${r.id}`}
          className="flex h-12 items-center justify-center rounded-2xl bg-gray-900 text-base font-bold text-white active:bg-gray-700"
        >
          거래로 등록
        </Link>
      </form>
    </li>
  );
}

export function RawReviewList({ items }: { items: ReviewRaw[] }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
      {items.map((r) => (
        <RawItem key={r.id} r={r} />
      ))}
    </ul>
  );
}
