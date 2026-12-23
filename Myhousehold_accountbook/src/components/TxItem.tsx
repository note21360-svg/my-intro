// 거래 한 줄 — 홈 최근 거래, 전체 목록, 달력 날짜 목록이 모두 이것 하나만 쓴다. 직접 입력한 거래만 눌러서 수정·삭제.
// 규칙: 거래 줄을 다른 파일에서 따로 만들지 않는다 (예전에 홈만 따로 만들었다가 금액 위치가 어긋났음).
//       오른쪽 끝 화살표 자리는 Wrap이 항상 만든다 → 누를 수 있든 없든 금액 끝이 같은 세로줄에 온다.
//       txRowGuard.test.ts가 이 규칙을 검사한다.

import Link from "next/link";
import type { ReactNode } from "react";
import { FitText } from "@/components/FitText";
import { GroupBadge } from "@/components/GroupBadge";
import { MemberAvatar } from "@/components/MemberAvatar";
import { formatWon } from "@/lib/money";
import { type TxRow, txLabel } from "@/lib/transactions";

export type DayTx = {
  id: string;
  kind: "expense" | "income" | "excluded";
  excludeReason: string | null;
  status: string;
  amount: number;
  refunded: number; // 환불·정산으로 줄어든 금액
  paymentMethod: string | null;
  counterparty: string | null;
  time: string | null; // "HH:MM"
  detail: string | null;
  memo: string | null;
  group: string | null;
  groupColor: number | null; // 대분류 고정 색 번호
  category: string | null;
  prevMonth: boolean;
  manual: boolean; // 직접 입력한 거래만 여기서 고친다
  memberName: string | null; // 누가 썼는지 (닉네임)
  memberColor: number | null;
};

/** 누를 수 있으면 링크, 아니면 그냥 줄. 화살표 자리(폭 고정)는 어느 쪽이든 항상 둔다. */
function Wrap({ href, children }: { href: string | null; children: ReactNode }) {
  const cls = "flex min-h-14 items-center gap-3 p-3";
  const arrow = (
    <span aria-hidden className={`w-2 shrink-0 text-gray-300 ${href ? "" : "invisible"}`}>
      ›
    </span>
  );
  return href ? (
    <Link href={href} aria-label="수정·삭제" className={`${cls} active:bg-gray-50`}>
      {children}
      {arrow}
    </Link>
  ) : (
    <div className={cls}>
      {children}
      {arrow}
    </div>
  );
}

export function toDayTx(t: TxRow): DayTx {
  return {
    id: t.id,
    kind: t.kind,
    excludeReason: t.exclude_reason,
    status: t.status,
    amount: t.amount,
    refunded: t.refunded_amount ?? 0,
    paymentMethod: t.payment_method,
    counterparty: t.counterparty,
    time: t.tx_time ? t.tx_time.slice(0, 5) : null,
    detail: t.detail,
    memo: t.memo,
    group: t.category?.parent?.name ?? null,
    groupColor: t.category?.parent?.color_index ?? null,
    category: t.category?.name ?? null,
    prevMonth: t.count_as_prev_month,
    manual: t.source === "manual",
    memberName: t.member?.display_name ?? null,
    memberColor: t.member?.color_index ?? null,
  };
}

/** compact: 홈 최근 거래용 (시각·비고 없이 짧게) */
export function TxItem({ t, compact = false }: { t: DayTx; compact?: boolean }) {
  const editable = t.kind !== "excluded" && t.manual;
  const cancelled = t.status === "cancelled";
  const label = txLabel({ kind: t.kind, status: t.status, categoryName: t.category, excludeReason: t.excludeReason });
  return (
    <li className={cancelled ? "opacity-50" : ""}>
      <Wrap href={editable ? `/tx/${t.id}` : null}>
        <MemberAvatar name={t.memberName} colorIndex={t.memberColor} />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5">
            {t.group && <GroupBadge name={t.group} colorIndex={t.groupColor} income={t.kind === "income"} />}
            <span
              className={`truncate ${t.group ? "text-[13px] font-medium text-gray-700" : "text-base font-semibold text-gray-900"} ${cancelled ? "line-through" : ""}`}
            >
              {label}
            </span>
            {cancelled && <span className="shrink-0 text-xs text-gray-500">취소됨</span>}
          </p>
          <FitText
            className="mt-0.5 text-gray-400"
            text={[
              compact ? null : t.time,
              t.counterparty,
              t.paymentMethod,
              t.kind === "income" && t.prevMonth ? "전달 수입" : null,
              t.refunded > 0 ? `환불·정산 −${formatWon(t.refunded)}` : null,
              t.detail,
              compact ? null : t.memo,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </div>
        <p
          className={`shrink-0 font-semibold tabular-nums ${t.kind === "income" ? "text-blue-700" : t.kind === "excluded" ? "text-gray-400" : ""}`}
        >
          {t.kind === "income" ? "+" : ""}
          {formatWon(t.refunded > 0 ? t.amount - t.refunded : t.amount)}
        </p>
      </Wrap>
    </li>
  );
}

