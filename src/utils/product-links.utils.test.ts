import assert from "node:assert";
import { test } from "node:test";
import type { InventoryProduct } from "./inventory.utils";
import { byArrival, indexByBrand, indexForShortlist, missingBrand } from "./product-links.utils";

const p = (code: string, name: string, price: number, entry_date: string | null) => ({ code, name, price, entry_date }) as InventoryProduct;

test("byArrival keeps only similar names, near price and near reception date", () => {
  const mine = p("1", "FRANELA MARCA CAB", 20000, "2026-10-01");
  const others = [
    p("a", "FRANELA CAB", 25000, "2026-10-04"),
    p("b", "FRANELA CAB", 25000, "2026-08-01"), // old
    p("c", "FRANELA CAB", 90000, "2026-10-01"), // price
    p("d", "TERMO NIÑO", 20000, "2026-10-01"), // name
  ];
  assert.deepEqual(byArrival(mine, indexForShortlist(others)).map((x) => x.code), ["a"]);
});

test("missingBrand flags a brand+measure La Fría does not carry, unless an unbranded one could be it", () => {
  const mine = p("1", "SILICON LIQUIDO GRAFI 30ML P2.5", 2500, null);
  const fria = [p("a", "IMP SILICON LIQUIDO BERNICE 30ML P2", 2000, null), p("b", "SILICON LIQUIDO GRAFI 100ML P5", 5000, null), p("d", "SILICONA CAPILAR 30ML", 6500, null)];
  assert.equal(missingBrand(mine, indexByBrand(fria)), "SILICON GRAFI 30ML");
  assert.equal(missingBrand(mine, indexByBrand([...fria, p("c", "SILICON LIQUIDO 30 ML", 2500, null)])), null);
});
