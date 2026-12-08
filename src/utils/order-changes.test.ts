import assert from "node:assert/strict";
import test from "node:test";
import type { OrderLine } from "../validations/purchase-order.validations";
import { applyChanges, type OrderChange, resolveQuantity, usualLot } from "./order-changes";

const set = (extra: Partial<Extract<OrderChange, { action: "set" }>> = {}): OrderChange => ({
  action: "set", lineId: "a", branch: "la-fria", code: "090450", name: "BOXER", group: "Ropa", qty: 15, unit: "doc", cost: 45000, ...extra,
});

test("adds a line, then edits the same one without losing the other branch or the cost", () => {
  const first = applyChanges([], [set()]);
  assert.equal(first.length, 1);
  const second = applyChanges(first, [set({ lineId: "b", qty: 20, cost: undefined }), set({ branch: "colon", code: "090125", qty: 5, cost: undefined })]);
  assert.equal(second.length, 1);
  assert.deepEqual(second[0].qty, { "la-fria": 20, colon: 5 });
  assert.equal(second[0].cost, 45000);
});

test("a cost does not survive a change of unit", () => {
  const lines = applyChanges(applyChanges([], [set()]), [set({ unit: "und", qty: 100, cost: undefined })]);
  assert.equal(lines[0].cost, null);
});

test("removing one branch keeps the line for the other; removing without branch drops it", () => {
  const both = applyChanges([], [set(), set({ branch: "colon", code: "090125", qty: 5 })]) as OrderLine[];
  assert.deepEqual(applyChanges(both, [{ action: "remove", lineId: "a", branch: "colon" }])[0].qty, { "la-fria": 15 });
  assert.equal(applyChanges(both, [{ action: "remove", lineId: "a" }]).length, 0);
});

test("purchases of 60, 120, 132 and 101 say they come in lots", () => {
  assert.equal(usualLot([120, 60, 132, 60, 120, 60, 60, 101]), 60);
  assert.equal(usualLot([7, 12, 30]), null);
});

test("pieces become dozens only when exact", () => {
  assert.deepEqual(resolveQuantity(216, "piezas", null, 60), { qty: 18, unit: "doc", piecesPerUnit: null, costFactor: 12 });
  assert.equal(resolveQuantity(50, "unidades", null, 60)?.unit, "und");
  assert.equal(resolveQuantity(15, "docenas", null, null)?.unit, "doc");
  assert.equal(resolveQuantity(18, undefined, null, 60), null);
  assert.equal(resolveQuantity(3, undefined, { unit: "bulto", pieces: 200 }, null)?.unit, "bulto");
});

test("lines carry no undefined values, which the database rejects", () => {
  const [line] = applyChanges([], [set({ cost: undefined, piecesPerUnit: undefined })]);
  assert.deepEqual(Object.entries(line).filter(([, v]) => v === undefined), []);
});
