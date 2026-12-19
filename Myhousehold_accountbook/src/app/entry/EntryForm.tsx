"use client";

// 수동 입력 폼 (PRD 8.2, 8.4). 지출은 현금·기타결제만, 수입은 급여만.

import { useActionState, useState, type ReactNode } from "react";
import { saveEntry, type EntryState } from "./actions";
import { shouldAskPrevMonth } from "@/lib/budget";
import { DETAIL_MAX, MANUAL_PAYMENT_METHODS, MEMO_MAX, formatWonInput, isValidYmd } from "@/lib/entry";

export type PickGroup = { id: string; name: string; temporary: boolean; children: { id: string; name: string }[] };

const chip = (on: boolean) =>
  `min-h-11 rounded-full px-4 text-sm font-medium ${on ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-800 active:bg-gray-200"}`;
const label = "block text-sm font-medium text-gray-600";
const input = "h-12 w-full rounded-xl border border-gray-300 px-3 text-base";

/** 수정할 때 처음 채울 값 */
export type EntryInitial = {
  kind: "expense" | "income";
  amount: number;
  date: string;
  paymentMethod: string | null;
  categoryId: string | null;
  prevMonth: boolean;
  detail: string | null;
  memo: string | null;
};

export function EntryForm({
  today,
  groups,
  lastPayment,
  lastCategoryId,
  initial,
  submit = saveEntry,
  footer,
  paymentOptions = MANUAL_PAYMENT_METHODS,
  rawId,
}: {
  today: string;
  groups: PickGroup[];
  lastPayment: string | null;
  lastCategoryId: string | null;
  initial?: EntryInitial; // 있으면 수정 모드: 지출/급여는 바꿀 수 없다
  submit?: (prev: EntryState, formData: FormData) => Promise<EntryState>;
  footer?: ReactNode; // 폼 맨 아래에 붙일 것 (예: 지우기 버튼)
  paymentOptions?: readonly string[]; // 결제수단 칩 (알림에서 등록할 때는 카드사도)
  rawId?: string; // 정리 화면의 '거래로 등록': 저장 후 이 알림에 연결
}) {
  const [state, action, pending] = useActionState<EntryState, FormData>(submit, { error: null });

  const startCategoryId = initial ? initial.categoryId : lastCategoryId;
  const lastGroup = groups.find((g) => g.children.some((c) => c.id === startCategoryId)) ?? null;
  const [kind, setKind] = useState<"expense" | "income">(initial?.kind ?? "expense");
  const [amount, setAmount] = useState(initial ? formatWonInput(String(initial.amount)) : "");
  const [date, setDate] = useState(initial?.date ?? today);
  const startPayment = initial ? initial.paymentMethod : lastPayment;
  const [payment, setPayment] = useState(
    startPayment && paymentOptions.includes(startPayment) ? startPayment : paymentOptions[0],
  );
  const [groupId, setGroupId] = useState<string | null>(lastGroup?.id ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(lastGroup ? startCategoryId : null);
  const [prevMonth, setPrevMonth] = useState(initial?.prevMonth ?? false);

  const group = groups.find((g) => g.id === groupId) ?? null;
  const askPrev = kind === "income" && isValidYmd(date) && shouldAskPrevMonth(date);

  return (
    <form action={action} className="space-y-5 pb-28">
      <input type="hidden" name="kind" value={kind} />
      {rawId && <input type="hidden" name="raw_id" value={rawId} />}

      {initial ? (
        <p className="text-sm text-gray-500">{kind === "expense" ? "지출" : "급여"} 수정</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-gray-100 p-1">
          {(["expense", "income"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`h-11 rounded-xl text-base font-medium ${kind === k ? "bg-white shadow-sm" : "text-gray-500"}`}
            >
              {k === "expense" ? "지출" : "급여"}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="amount" className={label}>
          금액
        </label>
        <div className="relative">
          <input
            id="amount"
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            required
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(formatWonInput(e.target.value))}
            className={`${input} pr-10 text-right text-xl font-bold tabular-nums`}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">원</span>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="date" className={label}>
          날짜
        </label>
        <input
          id="date"
          name="date"
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={input}
        />
      </div>

      {kind === "expense" ? (
        <>
          <fieldset className="space-y-2">
            <legend className={label}>결제수단</legend>
            <div className="grid grid-cols-2 gap-2">
              {paymentOptions.map((m) => (
                <label
                  key={m}
                  className={`flex h-12 items-center justify-center rounded-xl border text-base ${payment === m ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300"}`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    value={m}
                    checked={payment === m}
                    onChange={() => setPayment(m)}
                    className="sr-only"
                  />
                  {m}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className={label}>대분류</legend>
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
          </fieldset>

          {group && (
            <fieldset className="space-y-2">
              <legend className={label}>소분류</legend>
              <div className="flex flex-wrap gap-2">
                {group.children.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategoryId(c.id)}
                    className={chip(categoryId === c.id)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <input type="hidden" name="category_id" value={categoryId ?? ""} />
        </>
      ) : (
        <div className="space-y-2 rounded-2xl border border-gray-200 p-4">
          {askPrev && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              1~5일에 들어온 급여예요. 전달 수입인가요? 맞으면 아래 스위치를 켜 주세요.
            </p>
          )}
          <label className="flex min-h-12 items-center justify-between gap-3">
            <span className="text-base">전달 수입으로 처리</span>
            <input
              type="checkbox"
              name="count_as_prev_month"
              checked={prevMonth}
              onChange={(e) => setPrevMonth(e.target.checked)}
              className="h-6 w-6 accent-gray-900"
            />
          </label>
          <p className="text-xs text-gray-500">켜면 입금된 달의 전달 급여로 계산해요. 자동으로 바뀌지 않아요.</p>
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="detail" className={label}>
          세부사항 (사용목적)
        </label>
        <input
          id="detail"
          name="detail"
          maxLength={DETAIL_MAX}
          defaultValue={initial?.detail ?? ""}
          className={input}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="memo" className={label}>
          비고
        </label>
        <input id="memo" name="memo" maxLength={MEMO_MAX} defaultValue={initial?.memo ?? ""} className={input} />
      </div>

      {footer}

      {state.error && (
        <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">
          {state.error}
        </p>
      )}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-gray-200 bg-white/95 p-3">
        <div className="mx-auto max-w-[430px]">
          <button
            type="submit"
            disabled={pending}
            className="h-14 w-full rounded-2xl bg-gray-900 text-lg font-bold text-white active:bg-gray-700 disabled:opacity-50"
          >
            {pending ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
    </form>
  );
}
