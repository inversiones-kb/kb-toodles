import assert from "node:assert/strict";
import test from "node:test";
import { InventoryProduct, mergeStores } from "./inventory.utils";

const p = (code: string) => ({ code }) as InventoryProduct;

test("each real product once, including what only the other store sells", () => {
  const colon = [p("B1"), p("B2")];
  const rows = mergeStores([p("A1"), p("A2")], colon, (x) => (x.code === "A1" ? colon[0] : null));
  assert.deepEqual(rows.map((r) => [r.here?.code, r.there?.code]), [["A1", "B1"], ["A2", undefined], [undefined, "B2"]]);
});
