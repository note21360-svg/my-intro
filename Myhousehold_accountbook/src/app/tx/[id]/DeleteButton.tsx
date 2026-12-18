"use client";

import { useState, useTransition } from "react";
import { deleteEntry } from "@/app/entry/actions";

export function DeleteButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("이 거래를 지울까요? 지우면 되돌릴 수 없어요.")) return;
          setError(null);
          start(async () => {
            const r = await deleteEntry(id);
            if (r?.error) setError(r.error);
          });
        }}
        className="h-12 w-full rounded-2xl border border-red-300 text-base font-medium text-red-700 active:bg-red-50 disabled:opacity-50"
      >
        {pending ? "지우는 중…" : "이 거래 지우기"}
      </button>
      {error && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </div>
  );
}
