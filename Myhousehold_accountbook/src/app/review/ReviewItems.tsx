"use client";

// 저녁 정리 항목 (PRD 8.3). 한 번에 한 항목만 펼쳐서 칩으로 고른다.

import Link from "next/link";
import { useActionState, useState } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { shouldAskPrevMonth } from "@/lib/budget";
import { DETAIL_MAX, MEMO_MAX } from "@/lib/entry";
import { formatWon } from "@/lib/money";
import { EXCLUDE_REASONS } from "@/lib/review";
import { ignoreNotification, reviewTx, type ReviewState } from "./actions";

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
      </div>
      <p className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : ""}`}>
        {t.kind === "income" ? "+" : ""}
        {formatWon(t.amount)}
      </p>
    </div>
  );
}

function TextInputs() {
  return (
    <div className="grid grid-cols-2 gap-2">
      <input name="detail" maxLength={DETAIL_MAX} placeholder="세부사항" className={input} />
      <input name="memo" maxLength={MEMO_MAX} placeholder="비고" className={input} />
    </div>
  );
}

/** '앞으로 이 이름은 항상 이렇게' (기본 켬, PRD 6장) */
function Remember({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-xl bg-gray-50 px-3">
      <input type="checkbox" name="remember" defaultChecked className="h-5 w-5 shrink-0 accent-gray-900" />
      <span className="min-w-0 text-sm text-gray-700">
        앞으로 <span className="font-semibold">&lsquo;{name}&rsquo;</span>은(는) 항상 이렇게
      </span>
    </label>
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
  const [groupId, setGroupId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [mode, setMode] = useState<"classify" | "exclude">("classify");
  const [reason, setReason] = useState<string | null>(null);
  const group = groups.find((g) => g.id === groupId) ?? null;

  return (
    <form action={action} className="space-y-3 border-t border-gray-100 p-3">
      <input type="hidden" name="id" value={t.id} />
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

      <TextInputs />
      <Remember name={t.counterparty} />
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

/** 입금: 수입(급여) / 수입 아님 */
function IncomePanel({ t }: { t: ReviewTx }) {
  const [state, action, pending] = useActionState(reviewTx, START);
  const [prev, setPrev] = useState(false);
  return (
    <form action={action} className="space-y-3 border-t border-gray-100 p-3">
      <input type="hidden" name="id" value={t.id} />
      {shouldAskPrevMonth(t.date) && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">1~5일에 들어온 입금이에요. 급여라면 전달 수입인가요?</p>
      )}
      <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-gray-200 px-3">
        <span className="text-sm">급여일 때: 전달 수입으로 처리</span>
        <input
          type="checkbox"
          name="prev_month"
          checked={prev}
          onChange={(e) => setPrev(e.target.checked)}
          className="h-6 w-6 accent-gray-900"
        />
      </label>
      <TextInputs />
      <Remember name={t.counterparty} />
      <ErrorText state={state} />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="submit"
          name="action"
          value="not_income"
          disabled={pending}
          className="h-12 rounded-2xl border border-gray-300 text-base font-medium text-gray-700 active:bg-gray-50 disabled:opacity-50"
        >
          수입 아님
        </button>
        <button
          type="submit"
          name="action"
          value="income"
          disabled={pending}
          className="h-12 rounded-2xl bg-blue-700 text-base font-bold text-white active:bg-blue-800 disabled:opacity-50"
        >
          수입(급여)
        </button>
      </div>
    </form>
  );
}

export function TxReviewList({ items, groups }: { items: ReviewTx[]; groups: PickGroup[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
      {items.map((t) => (
        <li key={t.id}>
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
          {open === t.id && (t.kind === "income" ? <IncomePanel t={t} /> : <ExpensePanel t={t} groups={groups} />)}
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
