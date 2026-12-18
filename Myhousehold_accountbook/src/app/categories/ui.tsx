// 분류 화면에서 같이 쓰는 작은 조각들.

import { moveCategory, setCategoryHidden } from "./actions";
import { CATEGORY_NAME_MAX } from "@/lib/nickname";

const MESSAGES: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "저장했어요.", ok: true },
  dup: { text: "같은 이름이 이미 있어요.", ok: false },
  name: { text: `이름은 1~${CATEGORY_NAME_MAX}자로 입력해 주세요.`, ok: false },
  fail: { text: "저장하지 못했어요. 잠시 후 다시 해 주세요.", ok: false },
};

export async function Message({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? MESSAGES[sp.msg] : null;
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

const iconBtn =
  "flex h-11 w-11 items-center justify-center rounded-xl border border-gray-200 text-gray-700 active:bg-gray-100";

/** ▲ ▼ 순서 버튼 */
export function MoveButtons({ id, back, label }: { id: string; back: string; label: string }) {
  return (
    <div className="flex gap-1">
      {(["up", "down"] as const).map((dir) => (
        <form key={dir} action={moveCategory}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="dir" value={dir} />
          <button type="submit" className={iconBtn} aria-label={`${label} ${dir === "up" ? "위로" : "아래로"}`}>
            {dir === "up" ? "▲" : "▼"}
          </button>
        </form>
      ))}
    </div>
  );
}

/** 숨기기 / 다시 보이기 */
export function HideButton({ id, back, hidden }: { id: string; back: string; hidden: boolean }) {
  return (
    <form action={setCategoryHidden}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="hidden" value={hidden ? "0" : "1"} />
      <button
        type="submit"
        className="h-11 rounded-xl border border-gray-200 px-3 text-sm text-gray-700 active:bg-gray-100"
      >
        {hidden ? "보이기" : "숨기기"}
      </button>
    </form>
  );
}

export function Badges({ temporary, hidden }: { temporary?: boolean; hidden?: boolean }) {
  return (
    <>
      {temporary && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">임시</span>}
      {hidden && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">숨김</span>}
    </>
  );
}

export const inputCls = "h-11 min-w-0 flex-1 rounded-xl border border-gray-300 px-3 text-base";
export const primaryBtn = "h-11 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-medium text-white active:bg-gray-700";
