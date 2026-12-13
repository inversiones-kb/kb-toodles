import { test } from "node:test";
import assert from "node:assert/strict";
import { findLinkedMismatches, findMisplaced, tokens } from "@/utils/product-misplaced";
import type { Department } from "@/utils/product-families";

const dept = (families: [string, string][], items: [string, string, ("ai" | "ok")?][]): Department => ({
  families: families.map(([name, group]) => ({ name, group })),
  items: items.map(([c, f, s]) => ({ c, f, s: s ?? "ai" })),
});

test("plural and final e meet", () => {
  assert.deepEqual(tokens("Lentes de sol 3D"), tokens("LENTE SOL"));
});

test("the name says another family of the store", () => {
  const here = { "06": dept([["Lentes deportivos", "Lentes deportivos"], ["Lentes de ciclismo", "Lentes de ciclismo"]], [["060001", "Lentes deportivos"]]) };
  const found = findMisplaced([{ code: "060001", name: "LENTE CICLISMO P20" }], here, [{ family: "Lentes de ciclismo", group: "Lentes de ciclismo" }]);
  assert.equal(found.length, 1);
  assert.equal(found[0].to.group, "Lentes de ciclismo");
  // confirmed by a person: not flagged again
  const ok = { "06": dept([["Lentes deportivos", "Lentes deportivos"]], [["060001", "Lentes deportivos", "ok"]]) };
  assert.equal(findMisplaced([{ code: "060001", name: "LENTE CICLISMO P20" }], ok, [{ family: "Lentes de ciclismo", group: "Lentes de ciclismo" }]).length, 0);
});

test("linked product in different groups, same group named slightly different is fine", () => {
  const here = { "06": dept([["A", "Lentes deportivos"], ["B", "Lentes de sol"]], [["1", "A"], ["2", "B"]]) };
  const there = { "06": dept([["A", "Lentes de ciclismo"], ["B", "Lentes sol"]], [["10", "A"], ["20", "B"]]) };
  const found = findLinkedMismatches([{ code: "1", name: "X" }, { code: "2", name: "Y" }], here, there, [["1", "10"], ["2", "20"]]);
  assert.deepEqual(found.map((c) => c.code), ["1"]);
});
