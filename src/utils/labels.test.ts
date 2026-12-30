import { test } from "node:test";
import assert from "node:assert/strict";
import { labelRows, orderLabels } from "./labels";

test("each product starts after its own separator row, on a new row", () => {
  const rows = labelRows([
    { code: "A", name: "a", qty: 4 },
    { code: "B", name: "b", qty: 0 },
    { code: "C", name: "c", qty: 3 },
  ]);
  const seen = rows.map((r) => ("separator" in r ? `#${r.separator.code}` : r.cells.map((c) => c?.code ?? "-").join("")));
  assert.deepEqual(seen, ["#A", "AAA", "A--", "#C", "CCC"]);
});

test("an order is labelled by what came in, adding up rows of one code", () => {
  const line = (over: object) => ({ id: "x", description: "d", qty: {}, links: { "la-fria": { code: "A", name: "a" } }, unit: "doc", pieces_per_unit: 12, ...over }) as never;
  const made = orderLabels([line({ qty: { "la-fria": 5 }, received: { "la-fria": 4 } }), line({ qty: { "la-fria": 1 } }), line({ description: "nuevo", links: {}, qty: { "la-fria": 1 } })], "la-fria");
  assert.deepEqual(made, { items: [{ code: "A", qty: 60 }], missing: ["nuevo"] });
});
