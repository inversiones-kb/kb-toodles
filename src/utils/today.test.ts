import assert from "node:assert/strict";
import test from "node:test";
import { todayItems } from "./today";

const now = Date.parse("2026-12-07T12:00:00Z");
const ago = (days: number) => new Date(now - days * 864e5).toISOString();
const order = (over: object) => ({ id: "o1", ref: "7", supplier: "", status: "SENT", updated_at: ago(0), ...over });

test("nothing to do gives an empty list", () => {
  const shifts = [{ branch: "colon" as const, checkout_number: 1, status: "CHECKED", diff: 0, balanced: true }];
  assert.deepEqual(todayItems(shifts, [order({ sent_at: ago(2) })], "la-fria", now), []);
});

test("mismatched and unchecked registers, by branch, mismatches first", () => {
  const items = todayItems(
    [
      { branch: "colon", checkout_number: 2, status: "PENDING", diff: null, balanced: null },
      { branch: "la-fria", checkout_number: 3, status: "CHECKED", diff: -12000, balanced: false },
    ],
    [],
    "la-fria",
    now,
  );
  assert.deepEqual(items.map((i) => i.id), ["diff:la-fria", "open:colon"]);
  assert.match(items[0].detail, /Caja 3: -\$12\.000/);
  assert.equal(items[1].href, "/colon/dashboard/cuadre-de-cajas/diario");
});

test("orders: to rectify, late, with differences and stale drafts", () => {
  const items = todayItems(
    [],
    [
      order({ id: "a", status: "RECEIVED" }),
      order({ id: "b", status: "SENT", sent_at: ago(12) }),
      order({ id: "c", status: "RECTIFIED", diff_count: 2, rectified_at: ago(1) }),
      order({ id: "d", status: "RECTIFIED", diff_count: 2, rectified_at: ago(30) }), // old: forgotten
      order({ id: "e", status: "DRAFT", updated_at: ago(5) }),
    ],
    "colon",
    now,
  );
  assert.deepEqual(items.map((i) => i.id), ["differences", "rectify", "late", "drafts"]);
  assert.equal(items[0].href, "/colon/dashboard/pedidos/c");
});
