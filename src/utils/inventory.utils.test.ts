import assert from "node:assert/strict";
import test from "node:test";
import { buildInventory, filterInventory } from "./inventory.utils";

const products = buildInventory(
  [
    { code: "010001", name: "LÁPIZ NEGRO ", price: 1000, stock: 0 },
    { code: "020001", name: "MATERO", price: 5000, stock: 12 },
  ],
  [
    { code: "010001", date: "2025-01-01", supplier: "LUVE", qty: 5 },
    { code: "010001", date: "2026-02-01", supplier: "INDEFINIDO", qty: 3 },
    { code: "010001", date: "2026-02-01", supplier: null, qty: 4 },
    { code: "999999", date: "2026-02-01", supplier: "X", qty: 1 },
  ],
);

test("keeps the latest entry and the latest named supplier", () => {
  assert.equal(products.length, 2);
  assert.deepEqual(
    [products[0].entry_date, products[0].entry_qty, products[0].supplier, products[0].supplier_date],
    ["2026-02-01", 7, "LUVE", "2025-01-01"],
  );
  assert.equal(products[1].entry_date, null);
});

test("filters by words without accents, category and stock ceiling", () => {
  const codes = (search: string, category = "", maxStock: number | null = null) =>
    filterInventory(products, { search, category, maxStock }).map((p) => p.code);
  assert.deepEqual(codes("negro lapiz"), ["010001"]);
  assert.deepEqual(codes("", "02"), ["020001"]);
  assert.deepEqual(codes("", "", 0), ["010001"]);
  assert.deepEqual(codes("0200"), ["020001"]);
});
