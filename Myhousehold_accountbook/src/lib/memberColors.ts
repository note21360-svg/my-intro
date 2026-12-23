// 구성원 고정 색 (members.color_index, 들어온 순서대로 0, 1, …). 거래 목록 '누가 썼는지' 동그라미에 쓴다.
import { tint } from "./categoryColors.ts";

export const MEMBER_COLORS = ["#257de0", "#ec4899", "#00b894", "#f2a600"] as const;

export function memberColor(idx: number | null | undefined): string {
  return idx != null && idx >= 0 && idx < MEMBER_COLORS.length ? MEMBER_COLORS[idx] : "#6b7280";
}

export function memberBg(idx: number | null | undefined): string {
  return tint(memberColor(idx), 0.14);
}

/** 동그라미 안 글자: 닉네임 앞 3글자까지 (없으면 '?') */
export function memberShort(name: string | null | undefined): string {
  const chars = Array.from((name ?? "").trim());
  return chars.length ? chars.slice(0, 3).join("") : "?";
}
