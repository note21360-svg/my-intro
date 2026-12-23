// 재발 방지: 거래 한 줄은 components/TxItem.tsx 하나로만 그린다.
// 예전에 홈 '최근 거래'만 따로 만든 줄에서, 누를 수 있는 줄(화살표 ›)과 없는 줄의 금액 위치가 어긋났다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dirname, "..");
const ROW = "components/TxItem.tsx";

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsxFiles(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

test("거래 줄(누가 썼는지 동그라미 + 금액)은 TxItem 말고 다른 파일에서 따로 만들지 않는다", () => {
  const offenders = tsxFiles(SRC)
    .map((p) => relative(SRC, p).replaceAll("\\", "/"))
    .filter((p) => p !== ROW)
    .filter((p) => {
      const s = readFileSync(join(SRC, p), "utf8");
      return s.includes("<MemberAvatar") && s.includes("formatWon(");
    });
  assert.deepEqual(offenders, [], `TxItem을 쓰세요: ${offenders.join(", ")}`);
});

test("TxItem: 화살표 자리는 Wrap 한 곳에서만 만들고, 누를 수 있든 없든 항상 둔다", () => {
  const s = readFileSync(join(SRC, ROW), "utf8");
  assert.equal(s.split("›").length - 1, 1, "화살표(›)는 Wrap 안에 한 번만");
  assert.equal(s.split("{arrow}").length - 1, 2, "링크 줄과 그냥 줄 모두 {arrow}를 넣어야 함");
  assert.match(s, /invisible/, "누를 수 없는 줄은 화살표를 숨기되 자리는 남김");
});
