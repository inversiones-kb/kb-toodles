import assert from "node:assert/strict";
import test from "node:test";
import { MAX_GROUPS, MAX_PER_GROUP, suggestGroups } from "./suggestions";

const row = (code: string, stock: number, group = "A", price = 1000, desired = 20, min = 10) =>
  ({ product: { code, name: code, price, stock, entry_date: null }, desired, min, season: 1, rule: { label: group } }) as never;
const sales = (codes: string[], u = 100) => Object.fromEntries(codes.map((c) => [c, { n: 10, u }]));
const opts = (s: Record<string, { n: number; u: number }>, extra = {}) => ({ sales: s, pending: {}, skip: new Set<string>(), groupOf: (r: { rule: { label: string } }) => r.rule.label, ...extra });

test("only products that sell, are not covered by what is coming, and are not skipped", () => {
  const rows = [row("sells", 0), row("slow", 0), row("covered", 2), row("snoozed", 0), row("nosales", 0)];
  const s = { ...sales(["sells", "covered", "snoozed"]), ...sales(["slow"], 3) };
  const { groups } = suggestGroups(rows, opts(s, { pending: { covered: { way: 10, deposit: 0, unknown: false } }, skip: new Set(["snoozed"]) }) as never);
  assert.deepEqual(groups[0].items.map((i) => i.product.code), ["sells"]);
  assert.equal(groups[0].items[0].need, 20);
});

test("what is on the way is discounted from the need", () => {
  const { groups } = suggestGroups([row("a", 2)], opts(sales(["a"]), { pending: { a: { way: 5, deposit: 0, unknown: false } } }) as never);
  assert.equal(groups[0].items[0].need, 13); // 20 desired - 2 in stock - 5 coming
});

test("the list stays short and the most valuable come first", () => {
  const codes: string[] = [];
  const rows: never[] = [];
  for (let g = 0; g < MAX_GROUPS + 3; g++) {
    for (let i = 0; i < MAX_PER_GROUP + 4; i++) {
      const code = `${g}-${i}`;
      codes.push(code);
      rows.push(row(code, 0, `G${g}`, (g + 1) * 100));
    }
  }
  const { groups, otherGroups } = suggestGroups(rows, opts(sales(codes)) as never);
  assert.equal(groups.length, MAX_GROUPS);
  assert.equal(otherGroups, 3);
  assert.equal(groups[0].items.length, MAX_PER_GROUP);
  assert.equal(groups[0].rest.length, 4);
  assert.equal(groups[0].key, `G${MAX_GROUPS + 2}`); // the most expensive group sells the most value
});
