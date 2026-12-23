// 거래 줄 왼쪽: 누가 썼는지 (닉네임 앞 3글자까지, 구성원 고정 색). 3글자면 글씨만 작게
import { memberBg, memberColor, memberShort } from "@/lib/memberColors";

export function MemberAvatar({ name, colorIndex }: { name: string | null; colorIndex: number | null }) {
  const short = memberShort(name);
  const three = Array.from(short).length >= 3;
  return (
    <span
      title={name ?? undefined}
      aria-label={name ? `${name} 사용` : undefined}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold ${three ? "text-[9.5px] tracking-tight" : "text-[11px]"}`}
      style={{ backgroundColor: memberBg(colorIndex), color: memberColor(colorIndex) }}
    >
      {short}
    </span>
  );
}
