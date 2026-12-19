import assert from "node:assert/strict";
import test from "node:test";
import { buildCountItems, cleanPieces, cleanQty, cleanUnits, countOrderLines, shortNames } from "./count-list";
import type { InventoryProduct } from "./inventory.utils";

const p = (code: string, name: string, stock = 0) => ({ code, name, stock }) as InventoryProduct;

test("one row per product across stores, any of the searches, empty rows not ordered", () => {
  const own = [p("07001", "TINTE KERATON 10", 2), p("07002", "TINTE KERATON 7", 5), p("07003", "PEINE")];
  const other = [p("07101", "KERATON TONO 7", 1), p("07102", "TINTE LISSIA 1", 3)];
  const items = buildCountItems("la-fria", "keraton, lissia", own, other, (x) => (x.code === "07002" ? other[0] : null), () => 1.25);
  assert.deepEqual(items.map((i) => i.name), ["TINTE KERATON 7", "TINTE KERATON 10", "TINTE LISSIA 1"]);
  assert.deepEqual(items[0].stock, { "la-fria": 5, colon: 1 });

  const qty = cleanQty(items, { "0": { "la-fria": 3, colon: -1 }, "1": { colon: 4 }, "9": { colon: 1 } });
  assert.deepEqual(qty, { "0": { "la-fria": 3 }, "1": { colon: 4 } });
  const lines = countOrderLines(items, qty, "und", () => "x");
  assert.deepEqual(lines.map((l) => l.note), ["", "Nuevo en Colón"]);
  assert.equal(lines[0].links.colon?.code, "07101");

  const units = cleanUnits(items, { "0": "doc", "1": "toneladas", "9": "paq" });
  assert.deepEqual(units, { "0": "doc" });
  assert.deepEqual(countOrderLines(items, qty, "und", () => "x", units).map((l) => l.unit), ["doc", "und"]);
  const pieces = cleanPieces(items, { "0": 24, "1": 0.5, "9": 3 });
  assert.deepEqual(pieces, { "0": 24 });
  assert.deepEqual(countOrderLines(items, qty, "display", () => "x", {}, pieces).map((l) => l.pieces_per_unit), [24, undefined]);
});

test("short names drop the words almost every product shares", () => {
  assert.deepEqual(shortNames(["TINTE LISSIA 1-0", "TINTE LISSIA 3-0", "TINTE CREMA LISSIA NEGRO"]), ["1-0", "3-0", "CREMA NEGRO"]);
  assert.deepEqual(shortNames(["TINTE LISSIA 1-0"]), ["TINTE LISSIA 1-0"]);
});
