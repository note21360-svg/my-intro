// 거래 줄 앞의 대분류 배지. 색은 도넛 차트와 같은 대분류 고정 색(연한 바탕 + 색 점), 글씨는 읽기 쉽게 진한 회색.

import { categoryColor, tint } from "@/lib/categoryColors";

const INCOME_COLOR = "#2563eb";

export function GroupBadge({ name, colorIndex, income }: { name: string; colorIndex: number | null; income?: boolean }) {
  const color = income ? INCOME_COLOR : categoryColor(colorIndex);
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-semibold text-gray-800"
      style={{ background: tint(color) }}
    >
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: color }} />
      {name}
    </span>
  );
}
