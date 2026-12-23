// 설정 화면. 우리집 정보, 구성원·초대, 월 저축액, 닉네임, 본인 이름, 정리 알림, 자동 분류 규칙, 알림 수집 기기(토큰), 로그아웃.

import { headers } from "next/headers";
import { Suspense } from "react";
import Link from "next/link";
import { signOut, updateMonthlySaving, updateNickname, updateSelfName } from "@/app/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { kstParts } from "@/lib/kst";
import { formatWon } from "@/lib/money";
import { NICKNAME_MAX, SELF_NAME_MAX } from "@/lib/nickname";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { hourOf } from "@/lib/reminder";
import { vapidPublicKey } from "@/lib/webPush";
import { DeviceTokens, type DeviceRow } from "./DeviceTokens";
import { Members, type InviteView, type MemberView } from "./Members";
import { ReminderSettings } from "./ReminderSettings";
import { SpouseLink } from "./SpouseLink";
import { MyCards, type CardOwnerView } from "./MyCards";
import { isAutoCollected } from "@/lib/cards";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  saving: { text: "월 저축액은 0원 이상 숫자로 입력해 주세요.", ok: false },
  nickname: { text: `닉네임은 1~${NICKNAME_MAX}자로 입력해 주세요.`, ok: false },
  self_name: { text: `본인 이름은 ${SELF_NAME_MAX}자까지 입력해 주세요.`, ok: false },
  reminder: { text: "알림 시각을 다시 골라 주세요.", ok: false },
  save: { text: "저장하지 못했어요. 잠시 후 다시 해 주세요.", ok: false },
  invite_format: { text: "구글 이메일 주소를 정확히 입력해 주세요.", ok: false },
  invite_dup: { text: "이미 구성원이거나 초대한 이메일이에요.", ok: false },
  invite_admin: { text: "초대는 관리자만 할 수 있어요.", ok: false },
  invite_ok: { text: "초대를 등록했어요. 그 구글 계정으로 로그인하면 우리집에 들어와요.", ok: true },
  invite_cancel: { text: "초대를 취소했어요.", ok: true },
  link_confirm: { text: "확인 칸을 체크해 주세요.", ok: false },
  link_name: { text: "아내 이름은 50자까지 입력해 주세요.", ok: false },
  link_member: { text: "아내가 먼저 로그인해서 우리집에 들어와야 해요.", ok: false },
  link_done: { text: "이미 아내 연결을 적용했어요.", ok: false },
  link_ok: { text: "아내 연결을 적용했어요. 이제 아내 이체는 지출에서 빠져요.", ok: true },
  card_name: { text: "카드 이름은 1~20자로 입력해 주세요. (현금·기타결제는 따로 있어요)", ok: false },
  card_dup: { text: "이미 등록한 카드예요.", ok: false },
  card_ok: { text: "카드를 추가했어요. 직접 입력의 결제수단에 나와요.", ok: true },
  card_removed: { text: "카드를 뺐어요. 이미 입력한 거래는 그대로예요.", ok: true },
};

async function Message({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const sp = await searchParams;
  const key = typeof sp.error === "string" ? sp.error : null;
  const msg = key ? MESSAGES[key] : null;
  if (!msg) return null;
  return (
    <p
      role="status"
      className={`rounded-2xl p-3 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}
    >
      {msg.text}
    </p>
  );
}

function kstLabel(iso: string, withTime: boolean): string {
  const p = kstParts(new Date(iso));
  const two = (n: number) => String(n).padStart(2, "0");
  return withTime
    ? `${p.year}.${two(p.month)}.${two(p.day)} ${two(p.hour)}:${two(p.minute)}`
    : `${p.year}.${two(p.month)}.${two(p.day)}`;
}

async function loadDevices(myMemberId: string): Promise<DeviceRow[]> {
  const supabase = await createClient();
  const [{ data: rows }, { data: members }] = await Promise.all([
    supabase
      .from("device_tokens")
      .select("id, member_id, name, created_at, last_seen_at, revoked_at")
      .order("created_at", { ascending: false })
      .returns<
        { id: string; member_id: string; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null }[]
      >(),
    supabase.from("members").select("id, display_name, email").returns<{ id: string; display_name: string | null; email: string }[]>(),
  ]);
  const names = new Map((members ?? []).map((m) => [m.id, m.display_name ?? m.email]));
  return (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    owner: names.get(r.member_id) ?? "구성원",
    mine: r.member_id === myMemberId,
    createdAt: kstLabel(r.created_at, false),
    lastSeen: r.last_seen_at ? kstLabel(r.last_seen_at, true) : null,
    revoked: r.revoked_at !== null,
  }));
}

async function loadMembers(myUserId: string): Promise<{ members: MemberView[]; invites: InviteView[]; isAdmin: boolean }> {
  const supabase = await createClient();
  const [{ data: rows }, { data: inv }, { data: isAdmin }] = await Promise.all([
    supabase
      .from("members")
      .select("id, user_id, email, display_name, is_income_counted, created_at")
      .order("created_at")
      .returns<{ id: string; user_id: string; email: string; display_name: string | null; is_income_counted: boolean; created_at: string }[]>(),
    supabase.from("household_invites").select("id, email, created_at").order("created_at").returns<{ id: string; email: string; created_at: string }[]>(),
    supabase.rpc("am_i_admin"),
  ]);
  // 관리자 = 우리집을 처음 만든 구성원 (가장 먼저 등록)
  const firstId = rows?.[0]?.id;
  return {
    members: (rows ?? []).map((m) => ({
      id: m.id,
      name: m.display_name ?? m.email,
      email: m.email,
      me: m.user_id === myUserId,
      admin: m.id === firstId,
      incomeCounted: m.is_income_counted,
    })),
    invites: (inv ?? []).map((v) => ({ id: v.id, email: v.email, createdAt: kstLabel(v.created_at, false) })),
    isAdmin: isAdmin === true,
  };
}

async function loadCards(myUserId: string): Promise<CardOwnerView[]> {
  const supabase = await createClient();
  const [{ data: members }, { data: cards }, { data: devices }] = await Promise.all([
    supabase
      .from("members")
      .select("id, user_id, display_name, color_index, created_at")
      .order("created_at")
      .returns<{ id: string; user_id: string; display_name: string | null; color_index: number | null }[]>(),
    supabase.from("member_cards").select("id, member_id, name").order("created_at").returns<{ id: string; member_id: string; name: string }[]>(),
    supabase.from("device_tokens").select("member_id").is("revoked_at", null).returns<{ member_id: string }[]>(),
  ]);
  const withDevice = new Set((devices ?? []).map((d) => d.member_id));
  const list = (members ?? []).map((m) => ({
    memberId: m.id,
    name: m.display_name ?? "구성원",
    colorIndex: m.color_index,
    me: m.user_id === myUserId,
    cards: (cards ?? [])
      .filter((c) => c.member_id === m.id)
      .map((c) => ({ id: c.id, name: c.name, auto: isAutoCollected(c.name, withDevice.has(m.id)) })),
  }));
  // 내 카드를 맨 위에
  return [...list.filter((o) => o.me), ...list.filter((o) => !o.me)];
}

async function NicknameForm() {
  if (!getPublicSupabaseEnv()) return <SetupNeeded />;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <p className="text-sm text-red-700">다시 로그인해 주세요.</p>;
  const { data } = await supabase
    .from("members")
    .select("id, email, display_name, self_name, notify_time, notify_enabled, is_income_counted, households(name, monthly_saving, spouse_linked_at)")
    .eq("user_id", userId)
    .maybeSingle<{
      id: string;
      email: string;
      display_name: string | null;
      self_name: string | null;
      notify_time: string;
      notify_enabled: boolean;
      is_income_counted: boolean;
      households: { name: string; monthly_saving: number; spouse_linked_at: string | null } | null;
    }>();
  if (!data) return <p className="text-sm text-red-700">우리집에 등록되지 않은 계정이에요.</p>;
  const [devices, team, cardOwners] = await Promise.all([loadDevices(data.id), loadMembers(userId), loadCards(userId)]);
  const { count: pushCount } = await supabase.from("push_subscriptions").select("id", { count: "exact", head: true });
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "myhousehold-accountbook.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const ingestUrl = `${proto}://${host}/api/ingest`;

  return (
    <div className="space-y-4">
      <dl className="space-y-2 rounded-2xl border border-gray-200 p-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500">우리집</dt>
          <dd className="font-medium">{data.households?.name}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500">수입 집계 대상</dt>
          <dd className="font-medium">{data.is_income_counted ? "예" : "아니오"}</dd>
        </div>
      </dl>
      <Members members={team.members} invites={team.invites} isAdmin={team.isAdmin} />
      {team.isAdmin && (
        <SpouseLink
          linkedAt={data.households?.spouse_linked_at ? kstLabel(data.households.spouse_linked_at, false) : null}
          memberCount={team.members.length}
        />
      )}

      <MyCards owners={cardOwners} />

      <form action={updateMonthlySaving} className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <label htmlFor="monthly_saving" className="block text-sm font-medium text-gray-700">
          월 저축액
        </label>
        <div className="relative">
          <input
            id="monthly_saving"
            name="monthly_saving"
            inputMode="numeric"
            autoComplete="off"
            required
            defaultValue={(data.households?.monthly_saving ?? 0).toLocaleString("ko-KR")}
            className="h-12 w-full rounded-xl border border-gray-300 px-3 pr-10 text-right text-base font-semibold tabular-nums"
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">원</span>
        </div>
        <p className="text-xs leading-5 text-gray-500">
          이번 달 예산 = 전달 수입(급여) − 월 저축액. 0원 아래로는 내려가지 않아요.
          <br />
          지금 {formatWon(data.households?.monthly_saving ?? 0)} · 기본값 1,500,000원
        </p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>
      <form action={updateNickname} className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <label htmlFor="nickname" className="block text-sm font-medium text-gray-700">
          닉네임
        </label>
        <input
          id="nickname"
          name="nickname"
          defaultValue={data.display_name ?? ""}
          maxLength={NICKNAME_MAX}
          required
          autoComplete="nickname"
          className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
        />
        <p className="text-xs text-gray-500">화면에 보이는 이름이에요. 구글 계정({data.email})은 바뀌지 않아요.</p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>

      <form action={updateSelfName} className="space-y-3 rounded-2xl border border-gray-200 p-4">
        <label htmlFor="self_name" className="block text-sm font-medium text-gray-700">
          본인 이름 (이체 판별용)
        </label>
        <input
          id="self_name"
          name="self_name"
          defaultValue={data.self_name ?? ""}
          maxLength={SELF_NAME_MAX}
          autoComplete="name"
          placeholder="카카오뱅크에 찍히는 이름"
          className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
        />
        <p className="text-xs leading-5 text-gray-500">
          카카오뱅크 보낸 사람·받는 곳에 이 이름이 있으면 내 계좌 간 이체로 보고 수입·지출에서 빼요. 비우면 판별하지 않아요.
        </p>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700"
        >
          저장
        </button>
      </form>

      <ReminderSettings
        enabled={data.notify_enabled}
        hour={hourOf(data.notify_time)}
        deviceCount={pushCount ?? 0}
        vapidKey={vapidPublicKey()}
      />

      <Link
        href="/settings/rules"
        className="flex h-14 items-center justify-between rounded-2xl border border-gray-200 px-4 text-base font-medium active:bg-gray-50"
      >
        자동 분류 규칙
        <span aria-hidden className="text-gray-400">›</span>
      </Link>

      <DeviceTokens devices={devices} ingestUrl={ingestUrl} />

      <form action={signOut}>
        <button
          type="submit"
          className="h-12 w-full rounded-2xl border border-gray-300 text-base font-medium active:bg-gray-100"
        >
          로그아웃
        </button>
      </form>
    </div>
  );
}

export default function SettingsPage(props: PageProps<"/settings">) {
  return (
    <main className="space-y-4 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">설정</h1>
      </div>
      <Suspense>
        <Message searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-gray-400">불러오는 중…</p>}>
        <NicknameForm />
      </Suspense>
    </main>
  );
}
