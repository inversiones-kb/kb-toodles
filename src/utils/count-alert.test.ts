import { test } from "node:test";
import assert from "node:assert/strict";
import { countNotice } from "./count-alert";

test("the count notice says how many products differ", () => {
  const line = (id: string, counted: number) => ({ id, description: "d", qty: { "la-fria": 3 }, counted: { "la-fria": counted }, links: {}, unit: "und" });
  const order = (lines: object[]) => ({ id: "o1", supplier: "Valentina", lines }) as never;
  assert.equal(countNotice(order([line("a", 3)]), "la-fria", "Maikol Valero").body, "Valentina · 1 producto · contó Maikol. Todo coincide.");
  assert.match(countNotice(order([line("a", 3), line("b", 2)]), "la-fria", "Maikol").body, /2 productos .* 1 con diferencia\./);
});
