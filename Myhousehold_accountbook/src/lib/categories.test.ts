import { test } from "node:test";
import assert from "node:assert/strict";
import { groupCategories, type CategoryRow } from "./categories.ts";

const row = (p: Partial<CategoryRow> & Pick<CategoryRow, "id" | "name">): CategoryRow => ({
  parent_id: null,
  kind: "expense",
  sort_order: 0,
  is_hidden: false,
  is_temporary: false,
  ...p,
});

test("분류 묶기: 대분류 순서대로, 소분류는 각 대분류 아래에 순서대로", () => {
  const rows = [
    row({ id: "s2", name: "외식", parent_id: "food", sort_order: 2 }),
    row({ id: "food", name: "식비", sort_order: 2 }),
    row({ id: "fix", name: "고정비", sort_order: 1 }),
    row({ id: "s1", name: "식재료비", parent_id: "food", sort_order: 1 }),
    row({ id: "inc", name: "수입", kind: "income", sort_order: 1 }),
  ];
  const groups = groupCategories(rows, "expense");
  assert.deepEqual(groups.map((g) => g.name), ["고정비", "식비"]);
  assert.deepEqual(groups[1].children.map((c) => c.name), ["식재료비", "외식"]);
  assert.deepEqual(groupCategories(rows, "income").map((g) => g.name), ["수입"]);
});
