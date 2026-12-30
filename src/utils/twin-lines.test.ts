import assert from "node:assert/strict";
import test from "node:test";
import type { OrderLine } from "../validations/purchase-order.validations";
import { costsDiffer, findTwins, joinTwins } from "./twin-lines";

const link = (code: string) => ({ code, name: code });
const base = { description: "reloj", group: "", note: "", unit: "und" };
const fria: OrderLine = { ...base, id: "a", links: { "la-fria": link("240035"), colon: link("250100") }, qty: { "la-fria": 18 }, cost: 10000 };
const colon: OrderLine = { ...base, id: "b", links: { colon: link("250100") }, qty: { colon: 18 }, cost: 10000 };

test("a product written once per store becomes one line", () => {
  const [pair] = findTwins([fria, colon]);
  assert.equal(costsDiffer(pair), false);
  const [one, more] = joinTwins([fria, colon], pair);
  assert.deepEqual([one.id, one.qty, one.links.colon?.code, more], ["a", { "la-fria": 18, colon: 18 }, "250100", undefined]);
});

test("different costs are asked, counted lines and other units are left alone", () => {
  const [pair] = findTwins([fria, { ...colon, cost: 12500 }]);
  assert.equal(costsDiffer(pair), true);
  assert.equal(joinTwins([fria, colon], pair, 12500)[0].cost, 12500);
  assert.equal(findTwins([fria, { ...colon, counted: { colon: 18 } }]).length, 0);
  assert.equal(findTwins([fria, { ...colon, unit: "doc" }]).length, 0);
});
