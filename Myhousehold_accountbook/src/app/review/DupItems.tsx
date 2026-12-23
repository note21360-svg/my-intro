// 확인 필요 › 같은 거래가 두 번 들어온 것 같은 경우 (직접 입력 + 카드 알림).
// 답하기 전에는 확인 필요 쪽 거래가 합계에 들어가지 않는다.

import { formatWon } from "@/lib/money";
import { resolveDuplicate } from "./dupActions";

export type DupSide = { who: string | null; category: string | null; detail: string | null; time: string | null; merchant: string | null };
export type DupItem = {
  id: string; // 확인 필요로 간 거래
  date: string; // YYYY-MM-DD
  card: string;
  amount: number;
  manual: DupSide;
  auto: DupSide;
};

function md(ymd: string): string {
  const [, m, d] = ymd.split("-").map(Number);
  return `${m}월 ${d}일`;
}

export function DupList({ items }: { items: DupItem[] }) {
  return (
    <ul className="space-y-2">
      {items.map((t) => (
        <li key={t.id} className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-bold text-amber-900">⚠ 같은 거래가 두 번 들어온 것 같아요</p>
          <p className="text-sm">
            {md(t.date)} · {t.card} · <b className="tabular-nums">{formatWon(t.amount)}</b>
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs leading-relaxed">
            <div className="rounded-xl border border-gray-200 bg-white p-2">
              <p className="text-[11px] font-semibold text-gray-500">직접 입력{t.manual.who ? ` (${t.manual.who})` : ""}</p>
              <p className="break-all">{t.manual.category ?? "분류 없음"}</p>
              {t.manual.detail && <p className="break-all text-gray-500">{t.manual.detail}</p>}
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-2">
              <p className="text-[11px] font-semibold text-gray-500">카드 알림</p>
              <p>{t.auto.time ?? "시각 없음"}</p>
              <p className="break-all">{t.auto.merchant ?? "가맹점 없음"}</p>
            </div>
          </div>
          <form action={resolveDuplicate} className="space-y-2">
            <input type="hidden" name="id" value={t.id} />
            <button
              type="submit"
              name="action"
              value="merge"
              className="h-12 w-full rounded-xl bg-gray-900 text-base font-semibold text-white active:bg-gray-700"
            >
              같은 거래 → 하나로 합치기
            </button>
            <button
              type="submit"
              name="action"
              value="keep"
              className="h-12 w-full rounded-xl border border-gray-300 bg-white text-base font-semibold active:bg-gray-100"
            >
              다른 거래 → 둘 다 두기
            </button>
          </form>
          <p className="text-xs text-gray-500">합치면 직접 입력한 분류·세부사항은 그대로 두고 알림의 시각·가맹점만 채워요.</p>
        </li>
      ))}
    </ul>
  );
}
