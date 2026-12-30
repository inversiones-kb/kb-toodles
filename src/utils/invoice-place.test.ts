import { test } from "node:test";
import assert from "node:assert/strict";
import { invoicePlace } from "./invoice-place";

test("the store finds a product on the paper by its reference or row", () => {
  assert.equal(invoicePlace({ invoice: "a", id: "a-3" }, ["a"]), "Fila 3");
  assert.equal(invoicePlace({ invoice: "b", id: "b-2", row: 4 }, ["a", "b"]), "Hoja 2 · Fila 4");
  assert.equal(invoicePlace({ invoice: "a", id: "a-1", row: 1, ref: "AB-12" }, ["a"]), "Ref. AB-12");
  assert.equal(invoicePlace(undefined, []), "");
});
