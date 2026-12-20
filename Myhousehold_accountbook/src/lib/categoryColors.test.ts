import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_COLORS, categoryColor, tint } from "./categoryColors.ts";

test("대분류 색: 번호대로, 번호 없거나 범위 밖이면 회색", () => {
  assert.equal(CATEGORY_COLORS.length, 12);
  assert.equal(new Set(CATEGORY_COLORS).size, 12);
  assert.equal(categoryColor(0), "#257de0");
  assert.equal(categoryColor(10), "#8fbf2f");
  assert.equal(categoryColor(null), "#9ca3af");
  assert.equal(categoryColor(undefined), "#9ca3af");
  assert.equal(categoryColor(12), "#9ca3af");
  assert.equal(tint("#257de0"), "rgba(37, 125, 224, 0.16)");
});
