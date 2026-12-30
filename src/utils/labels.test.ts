import { test } from "node:test";
import assert from "node:assert/strict";
import { labelRows } from "./labels";

test("each product starts after its own separator row, on a new row", () => {
  const rows = labelRows([
    { code: "A", name: "a", qty: 4 },
    { code: "B", name: "b", qty: 0 },
    { code: "C", name: "c", qty: 3 },
  ]);
  const seen = rows.map((r) => ("separator" in r ? `#${r.separator.code}` : r.cells.map((c) => c?.code ?? "-").join("")));
  assert.deepEqual(seen, ["#A", "AAA", "A--", "#C", "CCC"]);
});
