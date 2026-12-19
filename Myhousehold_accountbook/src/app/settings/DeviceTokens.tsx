"use client";

// 설정 > 알림 수집 기기: 기기 토큰 발급·폐기 (PRD 10.3)
// 토큰은 발급 직후 이 화면에서 한 번만 보인다. DB에는 해시만 있어서 다시 보여줄 수 없다.

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { DEVICE_NAME_MAX } from "@/lib/deviceToken";
import { issueDeviceToken, revokeDeviceToken, type IssueState } from "./deviceActions";

export type DeviceRow = {
  id: string;
  name: string;
  owner: string;
  mine: boolean;
  createdAt: string; // "2026.12.18" 같은 한국 날짜
  lastSeen: string | null; // "12.18 21:03"
  revoked: boolean;
};

function TokenBox({ token, name }: { token: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3">
      <p className="text-sm font-semibold text-amber-900">‘{name}’ 토큰이 발급됐어요</p>
      <p className="break-all rounded-xl bg-white p-3 font-mono text-sm select-all">{token}</p>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(token);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
        className="h-11 w-full rounded-xl bg-amber-600 text-base font-medium text-white active:bg-amber-700"
      >
        {copied ? "복사했어요" : "복사하기"}
      </button>
      <p className="text-xs leading-5 text-amber-900">
        이 화면을 벗어나면 다시 볼 수 없어요. 잃어버리면 폐기하고 새로 발급하면 돼요.
        <br />
        카톡·메모 등 다른 곳에 저장하지 말고, MacroDroid에만 붙여 넣어 주세요.
      </p>
    </div>
  );
}

function RevokeButton({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`‘${name}’ 토큰을 폐기할까요? 폐기하면 이 기기의 알림은 더 이상 받지 않아요.`)) return;
          setError(null);
          start(async () => {
            const r = await revokeDeviceToken(id);
            if (r.error) setError(r.error);
          });
        }}
        className="h-10 shrink-0 rounded-xl border border-red-300 px-3 text-sm font-medium text-red-700 active:bg-red-50 disabled:opacity-50"
      >
        {pending ? "폐기 중…" : "폐기"}
      </button>
      {error && <p role="alert" className="basis-full text-xs text-red-700">{error}</p>}
    </>
  );
}

export function DeviceTokens({ devices, ingestUrl }: { devices: DeviceRow[]; ingestUrl: string }) {
  const [state, action, pending] = useActionState<IssueState, FormData>(issueDeviceToken, null);
  const active = devices.filter((d) => !d.revoked);
  const revoked = devices.filter((d) => d.revoked);

  return (
    <section className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <div>
        <h2 className="text-sm font-medium text-gray-700">알림 수집 기기</h2>
        <p className="mt-1 text-xs leading-5 text-gray-500">
          카드·은행 알림을 보내는 폰마다 토큰을 하나씩 발급해요. 토큰이 있어야 알림을 받아요.
        </p>
      </div>

      <div className="space-y-1 rounded-xl bg-gray-50 p-3">
        <p className="text-xs text-gray-500">수집 주소 (MacroDroid에 넣는 주소)</p>
        <p className="font-mono text-sm break-all select-all">{ingestUrl}</p>
      </div>

      {state?.token && state.name && <TokenBox key={state.token} token={state.token} name={state.name} />}

      {active.length === 0 ? (
        <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-500">아직 발급한 토큰이 없어요.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
          {active.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{d.name}</p>
                <p className="text-xs text-gray-500">
                  {d.owner} · 발급 {d.createdAt}
                  <br />
                  마지막 수신 {d.lastSeen ?? "아직 없음"}
                </p>
              </div>
              {d.mine && <RevokeButton id={d.id} name={d.name} />}
            </li>
          ))}
        </ul>
      )}

      <form action={action} className="space-y-2">
        <label htmlFor="device_name" className="block text-sm text-gray-700">
          새 기기 이름
        </label>
        <input
          id="device_name"
          name="device_name"
          placeholder="예: 내 폰"
          maxLength={DEVICE_NAME_MAX}
          required
          autoComplete="off"
          className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
        />
        {state?.error && (
          <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-800">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700 disabled:opacity-50"
        >
          {pending ? "발급 중…" : "토큰 발급"}
        </button>
      </form>

      <Link
        href="/settings/notifications"
        className="flex h-11 items-center justify-center rounded-2xl border border-gray-200 text-sm font-medium text-gray-700 active:bg-gray-50"
      >
        받은 알림 보기 ›
      </Link>

      {revoked.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 text-gray-500">폐기한 토큰 {revoked.length}개</summary>
          <ul className="space-y-1 text-xs text-gray-400">
            {revoked.map((d) => (
              <li key={d.id}>
                {d.name} · {d.owner} · 발급 {d.createdAt}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
