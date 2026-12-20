/**
 * 지출 대분류 고정 색 (DB categories.color_index와 짝, 0017 마이그레이션).
 * 0~10은 서로 구분되도록 검사한 순서(색약 시뮬레이션 포함), 11은 회색(임시 분류·색을 다 쓴 뒤 만든 대분류).
 * 비슷한 색이 이웃할 수 있으므로 도넛 아래 목록에 이름을 꼭 같이 보여준다.
 */
export const CATEGORY_COLORS = [
  "#257de0", // 파랑
  "#f47230", // 주황
  "#00b894", // 청록
  "#f2a600", // 노랑
  "#ee7fac", // 분홍
  "#008a17", // 초록
  "#6a4ce2", // 보라
  "#ec4647", // 빨강
  "#2bb3d6", // 하늘
  "#b07a3c", // 갈색
  "#8fbf2f", // 연두
  "#9ca3af", // 회색
] as const;

export const GRAY_INDEX = 11;

/** 색 번호 → 색. 번호가 없으면(미분류 등) 회색 */
export function categoryColor(index: number | null | undefined): string {
  if (index === null || index === undefined || index < 0 || index >= CATEGORY_COLORS.length) {
    return CATEGORY_COLORS[GRAY_INDEX];
  }
  return CATEGORY_COLORS[index];
}

/** 배지 바탕용 연한 색 ("#rrggbb" → rgba, 투명도 a) */
export function tint(hex: string, a = 0.16): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
