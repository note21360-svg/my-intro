// 거래 줄 왼쪽: 누가 썼는지 (닉네임 앞 2글자, 구성원 고정 색)
import { memberBg, memberColor, memberShort } from "@/lib/memberColors";

export function MemberAvatar({ name, colorIndex }: { name: string | null; colorIndex: number | null }) {
  return (
    <span
      title={name ?? undefined}
      aria-label={name ? `${name} 사용` : undefined}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
      style={{ backgroundColor: memberBg(colorIndex), color: memberColor(colorIndex) }}
    >
      {memberShort(name)}
    </span>
  );
}
