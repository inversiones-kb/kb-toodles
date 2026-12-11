import assert from "node:assert/strict";
import test from "node:test";
import { mergeByBranch } from "./assistant";
import { linkIndex, withTwins } from "./link-index";

const links = linkIndex([
  { codes: { colon: "1", "la-fria": "A" } },
  { codes: { colon: "2", "la-fria": null } },
]);
const p = (branch: "colon" | "la-fria", code: string, name: string) => ({ branch, code, name, stock: 1, price: 1000 });

test("linked codes share a row whatever their names; a decided one is never paired by name", () => {
  const rows = mergeByBranch([p("la-fria", "A", "VINILO PARCHESITO"), p("colon", "1", "VINILO AMARILLO"), p("colon", "2", "FOAMI"), p("la-fria", "B", "FOAMI")], links);
  assert.deepEqual(rows.map((r) => Object.keys(r.stock).length).sort(), [1, 1, 2]);
});

test("undecided products still pair by name", () => {
  assert.equal(mergeByBranch([p("colon", "9", "LANA"), p("la-fria", "Z", "LANA")], links).length, 1);
});

test("withTwins adds the linked product the search missed", () => {
  const out = withTwins(links, { colon: [{ code: "1" }], "la-fria": [] }, { "la-fria": [{ code: "A" }, { code: "B" }] });
  assert.deepEqual(out["la-fria"], [{ code: "A" }]);
});
