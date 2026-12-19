import assert from "node:assert/strict";
import test from "node:test";
import { cleanPieces, cleanQty, cleanUnits, countOrderLines, draftEntry, draftItems, listName, shortNames } from "./count-list";
import type { InventoryProduct } from "./inventory.utils";
import { orderFileName, supplierQty, uniqueSuppliers } from "./orders.utils";

const p = (code: string, name: string, stock = 0) => ({ code, name, stock }) as InventoryProduct;

test("one entry per product from either store; empty rows not ordered", () => {
  const a = p("07002", "TINTE KERATON 7", 5);
  const b = p("07101", "KERATON TONO 7", 1);
  assert.equal(draftEntry("la-fria", a, b, "keraton", "1")[0], draftEntry("colon", b, a, "", "2")[0]);
  const draft = Object.fromEntries([
    draftEntry("la-fria", p("07001", "TINTE KERATON 10"), null, " Keraton ", "1"),
    draftEntry("la-fria", a, b, "keraton", "1"),
    draftEntry("colon", p("07102", "AGUA 30", 3), null, "agua", "2"),
  ]);
  const items = draftItems(draft, (_, code) => (code === "07101" ? 1 : 5), () => 1.25);
  assert.deepEqual(items.map((i) => [i.section, i.name]), [["keraton", "TINTE KERATON 7"], ["keraton", "TINTE KERATON 10"], ["agua", "AGUA 30"]]);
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

test("quantities read as they are said to the supplier", () => {
  assert.equal(supplierQty(1, "caja"), "1 caja");
  assert.equal(supplierQty(2, "display", 24), "2 displays de 24");
  assert.equal(supplierQty(12, "und", 1), "12 und");
  assert.equal(supplierQty(2, "doc", 12), "2 docenas");
});

test("suppliers are not repeated and the file name says whose order it is", () => {
  assert.deepEqual(uniqueSuppliers(["Mundial", "mundial ", "MUNDIAL", "", "Éxito"]), ["Éxito", "Mundial"]);
  assert.equal(orderFileName({ supplier: "Mundial", ref: "7/2", created_at: "2026-12-19T10:00:00Z" }), "Pedido - Mundial - 7-2 - 19-12-2026.pdf");
  assert.equal(orderFileName({ supplier: "", ref: "", created_at: "2026-12-19" }), "Pedido - 19-12-2026.pdf");
});

test("a list is named after its blocks, counting what does not fit", () => {
  assert.equal(listName(["agua oxigenada", "MATIZANTE", "ampolla"]), "Agua oxigenada, Matizante y Ampolla");
  assert.equal(listName(["lapiz"]), "Lapiz");
  const long = listName(["agua oxigenada thyms", "matizante nikol", "ampolla lehit", "compacto nailen"]);
  assert.equal(long, "Agua oxigenada thyms, Matizante nikol, Ampolla lehit y 1 más");
});
