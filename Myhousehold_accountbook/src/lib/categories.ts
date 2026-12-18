// 분류: 대분류·소분류 2단계 (PRD 7장, 9장)

export type CategoryKind = "expense" | "income";

export type CategoryRow = {
  id: string;
  parent_id: string | null;
  kind: CategoryKind;
  name: string;
  sort_order: number;
  is_hidden: boolean;
  is_temporary: boolean;
};

export type CategoryGroup = CategoryRow & { children: CategoryRow[] };

const byOrder = (a: CategoryRow, b: CategoryRow) =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name, "ko");

/** 평평한 목록을 종류별 '대분류 + 소분류' 묶음으로 바꾼다. 순서는 sort_order. */
export function groupCategories(rows: CategoryRow[], kind: CategoryKind): CategoryGroup[] {
  const parents = rows.filter((r) => r.kind === kind && r.parent_id === null).sort(byOrder);
  return parents.map((p) => ({
    ...p,
    children: rows.filter((r) => r.parent_id === p.id).sort(byOrder),
  }));
}
