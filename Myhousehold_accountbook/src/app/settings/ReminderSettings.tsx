"use client";

// 정리 알림 설정 (PRD 8.3): 시각·사용 여부(구성원별) + 이 기기에서 알림 받기 + 테스트 알림.

import { useEffect, useState, useTransition } from "react";
import { hourLabel } from "@/lib/reminder";
import { removePushSubscription, savePushSubscription, sendTestPush, updateReminder, type PushResult } from "./reminderActions";

type DeviceState = "checking" | "unsupported" | "denied" | "off" | "on";

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const android = /Android/.test(ua);
  const ios = /iPhone|iPad/.test(ua);
  const browser = /SamsungBrowser/.test(ua) ? "삼성 인터넷" : /Chrome/.test(ua) ? "크롬" : "브라우저";
  return `${android ? "안드로이드" : ios ? "아이폰" : "컴퓨터"} ${browser}`;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

export function ReminderSettings({
  enabled,
  hour,
  deviceCount,
  vapidKey,
}: {
  enabled: boolean;
  hour: number;
  deviceCount: number;
  vapidKey: string | null;
}) {
  const [state, setState] = useState<DeviceState>("checking");
  const [result, setResult] = useState<PushResult | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (alive) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (alive) setState("denied");
        return;
      }
      const sub = await currentSubscription().catch(() => null);
      if (alive) setState(sub ? "on" : "off");
    })();
    return () => {
      alive = false;
    };
  }, []);

  const turnOn = () =>
    start(async () => {
      setResult(null);
      if (!vapidKey) {
        setResult({ ok: false, message: "서버 알림 설정(VAPID 키)이 아직 없어요." });
        return;
      }
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          setState(perm === "denied" ? "denied" : "off");
          setResult({
            ok: false,
            message:
              perm === "denied"
                ? "알림이 차단돼 있어요. 주소창 왼쪽 아이콘 → 권한 → 알림을 '허용'으로 바꾼 뒤 다시 눌러 주세요."
                : "크롬이 허용 창을 접어 뒀어요. 주소창 왼쪽의 줄 그어진 종 아이콘을 눌러 '허용'한 뒤 다시 눌러 주세요.",
          });
          return;
        }
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(vapidKey) }));
        const r = await savePushSubscription(JSON.parse(JSON.stringify(sub)), deviceLabel());
        setResult(r);
        if (r.ok) setState("on");
      } catch {
        setResult({ ok: false, message: "이 기기에서 알림을 켜지 못했어요." });
      }
    });

  const turnOff = () =>
    start(async () => {
      setResult(null);
      const sub = await currentSubscription().catch(() => null);
      if (!sub) {
        setState("off");
        return;
      }
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => false);
      setResult(await removePushSubscription(endpoint));
      setState("off");
    });

  const test = () =>
    start(async () => {
      setResult(null);
      setResult(await sendTestPush());
    });

  const stateText: Record<DeviceState, string> = {
    checking: "확인 중…",
    unsupported: "이 브라우저는 웹 푸시를 지원하지 않아요. 안드로이드 크롬에서 열어 주세요.",
    denied: "이 기기에서 알림이 차단돼 있어요. 크롬 주소창 왼쪽 아이콘 → 권한 → 알림을 '허용'으로 바꿔 주세요.",
    off: "이 기기는 알림을 받지 않아요.",
    on: "이 기기에서 알림을 받아요.",
  };

  return (
    <section className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <h2 className="text-sm font-medium text-gray-700">정리 알림</h2>
      <form action={updateReminder} className="space-y-3">
        <label className="flex min-h-12 items-center justify-between gap-3">
          <span className="text-base">알림 받기</span>
          <input type="checkbox" name="notify_enabled" defaultChecked={enabled} className="h-6 w-6 accent-gray-900" />
        </label>
        <label htmlFor="notify_hour" className="block text-sm text-gray-600">
          알림 시각 (매일)
        </label>
        <select
          id="notify_hour"
          name="notify_hour"
          defaultValue={String(hour)}
          className="h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-base"
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
        <p className="text-xs leading-5 text-gray-500">
          하루 한 번 보내요. 정리할 항목이 없는 날도 “정리할 거래가 없어요”라고 알려줘요. 시각은 정시 단위예요. 다른 구성원과 따로 정해요.
        </p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>

      <div className="space-y-2 border-t border-gray-100 pt-3">
        <p className="text-sm text-gray-700">{stateText[state]}</p>
        <p className="text-xs text-gray-500">내 계정으로 알림 받는 기기: {deviceCount}대</p>
        {state === "off" && (
          <button
            type="button"
            onClick={turnOn}
            disabled={pending}
            className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700 disabled:opacity-50"
          >
            이 기기에서 알림 받기
          </button>
        )}
        {state === "on" && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={test}
              disabled={pending}
              className="h-12 rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700 disabled:opacity-50"
            >
              테스트 알림
            </button>
            <button
              type="button"
              onClick={turnOff}
              disabled={pending}
              className="h-12 rounded-2xl border border-gray-300 text-base font-medium active:bg-gray-100 disabled:opacity-50"
            >
              이 기기 끄기
            </button>
          </div>
        )}
        {result && (
          <p role="status" className={`rounded-xl p-3 text-sm ${result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
            {result.message}
          </p>
        )}
      </div>
    </section>
  );
}
