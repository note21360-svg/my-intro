"use client";

// 규칙 한 개 추가·수정 폼. 종류에 따라 처리 칩이 바뀐다.

import { useActionState, useEffect, useState } from "react";
import type { PickGroup } from "@/app/entry/EntryForm";
import { EXCLUDE_REASONS } from "@/lib/review";
import { RULE_KINDS, RULE_PATTERN_MAX, actionsFor, type RuleAction, type RuleKind } from "@/lib/rules";
import { deleteRule, saveRule, type RuleState } from "./actions";

export type RuleItem = {
  id: string;
  kind: RuleKind;
  pattern: string;
  action: RuleAction;
  categoryId: string | null;
  reason: string | null;
  label: string; // 처리 설명
};

const chip = (on: boolean) =>
  `min-h-11 rounded-full px-4 text-sm font-medium ${on ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-800 active:bg-gray-200"}`;
const ACTION_LABEL: Record<RuleAction, string> = {
  category: "분류 지정",
  exclude: "지출 제외",
  income: "수입(급여)",
  not_income: "수입 아님",
};
const START: RuleState = { error: null, saved: false };

function Form({ groups, rule, onDone }: { groups: PickGroup[]; rule: RuleItem | null; onDone: () => void }) {
  const [state, action, pending] = useActionState(saveRule, START);
  const [delState, delAction, deleting] = useActionState(deleteRule, START);
  const [kind, setKind] = useState<RuleKind>(rule?.kind ?? "merchant");
  const [act, setAct] = useState<RuleAction>(rule?.action ?? "category");
  const startGroup = groups.find((g) => g.children.some((c) => c.id === rule?.categoryId)) ?? null;
  const [groupId, setGroupId] = useState<string | null>(startGroup?.id ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(rule?.categoryId ?? null);
  const [reason, setReason] = useState<string | null>(rule?.reason ?? null);
  const group = groups.find((g) => g.id === groupId) ?? null;
  const allowed = actionsFor(kind);

  useEffect(() => {
    if (state.saved || delState.saved) onDone();
  }, [state.saved, delState.saved, onDone]);

  const ready = act === "category" ? !!categoryId : act === "exclude" ? !!reason : true;

  return (
    <div className="space-y-3 border-t border-gray-100 bg-gray-50/50 p-3">
      <form action={action} className="space-y-3">
        {rule && <input type="hidden" name="id" value={rule.id} />}
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="action" value={act} />
        <input type="hidden" name="category_id" value={act === "category" ? (categoryId ?? "") : ""} />
        <input type="hidden" name="reason" value={act === "exclude" ? (reason ?? "") : ""} />

        {!rule && (
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-gray-100 p-1">
            {RULE_KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                onClick={() => {
                  setKind(k.value);
                  setAct(actionsFor(k.value)[0]);
                }}
                className={`h-10 rounded-xl text-sm font-medium ${kind === k.value ? "bg-white shadow-sm" : "text-gray-500"}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}
        <label className="block space-y-1">
          <span className="text-sm text-gray-600">{RULE_KINDS.find((k) => k.value === kind)?.help}에 이 글자가 들어 있으면</span>
          <input
            name="pattern"
            defaultValue={rule?.pattern ?? ""}
            maxLength={RULE_PATTERN_MAX}
            required
            className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          {allowed.map((a) => (
            <button key={a} type="button" onClick={() => setAct(a)} className={chip(act === a)}>
              {ACTION_LABEL[a]}
            </button>
          ))}
        </div>

        {act === "category" && (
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
                </button>
              ))}
            </div>
            {group && (
              <div className="flex flex-wrap gap-2 rounded-2xl bg-white p-2">
                {group.children.map((c) => (
                  <button key={c.id} type="button" onClick={() => setCategoryId(c.id)} className={chip(categoryId === c.id)}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {act === "exclude" && (
          <div className="flex flex-wrap gap-2">
            {EXCLUDE_REASONS.map((r) => (
              <button key={r.value} type="button" onClick={() => setReason(r.value)} className={chip(reason === r.value)}>
                {r.label}
              </button>
            ))}
          </div>
        )}

        {(state.error || delState.error) && (
          <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-800">
            {state.error ?? delState.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || !ready}
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-bold text-white active:bg-gray-700 disabled:opacity-40"
        >
          {pending ? "저장 중…" : "저장"}
        </button>
      </form>
      {rule && (
        <form
          action={delAction}
          onSubmit={(e) => {
            if (!confirm("이 규칙을 지울까요? 이미 분류된 거래는 그대로예요.")) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={rule.id} />
          <button
            type="submit"
            disabled={deleting}
            className="h-11 w-full rounded-2xl border border-red-200 text-sm font-medium text-red-700 active:bg-red-50 disabled:opacity-50"
          >
            규칙 지우기
          </button>
        </form>
      )}
    </div>
  );
}

export function RuleList({ rules, groups }: { rules: RuleItem[]; groups: PickGroup[] }) {
  const [open, setOpen] = useState<string | null>(null); // 규칙 id 또는 "new"
  const close = () => setOpen(null);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-gray-200">
        <button
          type="button"
          onClick={() => setOpen(open === "new" ? null : "new")}
          className="flex h-12 w-full items-center justify-center text-base font-medium text-gray-800 active:bg-gray-50"
        >
          {open === "new" ? "닫기" : "+ 새 규칙"}
        </button>
        {open === "new" && <Form groups={groups} rule={null} onDone={close} />}
      </div>

      {RULE_KINDS.map((k) => {
        const list = rules.filter((r) => r.kind === k.value);
        return (
          <section key={k.value} className="space-y-2">
            <h2 className="text-base font-bold">
              {k.label} 규칙 <span className="tabular-nums text-gray-500">{list.length}</span>
            </h2>
            {list.length === 0 ? (
              <p className="rounded-2xl bg-gray-50 p-3 text-sm text-gray-500">아직 없어요.</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200">
                {list.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(open === r.id ? null : r.id)}
                      aria-expanded={open === r.id}
                      className="flex min-h-12 w-full items-center gap-3 p-3 text-left active:bg-gray-50"
                    >
                      <span className="min-w-0 flex-1 truncate text-base font-medium">{r.pattern}</span>
                      <span className="shrink-0 text-sm text-gray-500">→ {r.label}</span>
                    </button>
                    {open === r.id && <Form groups={groups} rule={r} onDone={close} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
