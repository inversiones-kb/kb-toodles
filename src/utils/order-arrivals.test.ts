import assert from "node:assert/strict";
import test from "node:test";
import { allocateReceipts, pendingInAdn } from "./order-arrivals";
import type { OrderLine } from "@/validations/purchase-order.validations";

test("a delivery is credited to the oldest order that still needs pieces, not to both", () => {
  const wants = [
    { sentDay: "2026-10-01", ordered: 100 },
    { sentDay: "2026-10-10", ordered: 100 },
  ];
  // 100 arrived on the 12th: it belongs to the first order; the second still waits.
  const a = allocateReceipts(wants, [{ date: "2026-10-12", qty: 100 }]);
  assert.deepEqual(a.map((x) => x.received), [100, 0]);
  // 150 arrived: 100 for the first, 50 for the second.
  assert.deepEqual(allocateReceipts(wants, [{ date: "2026-10-12", qty: 150 }]).map((x) => x.received), [100, 50]);
});

test("a delivery before an order was sent does not count for it", () => {
  const a = allocateReceipts(
    [{ sentDay: "2026-10-01", ordered: 50 }, { sentDay: "2026-10-20", ordered: 50 }],
    [{ date: "2026-10-05", qty: 50 }],
  );
  assert.deepEqual(a.map((x) => x.received), [50, 0]);
});

test("order of the list does not matter, and an uncountable order takes what is left", () => {
  const a = allocateReceipts(
    [{ sentDay: "2026-10-10", ordered: null }, { sentDay: "2026-10-01", ordered: 30 }],
    [{ date: "2026-10-12", qty: 100 }],
  );
  assert.deepEqual(a.map((x) => x.received), [70, 30]); // the older (30) is served first
  assert.equal(a[1].last, "2026-10-12");
});

test("a store is loaded only when ADN covers every product that arrived", () => {
  const line = (id: string, code: string | null, qty: number, received?: number) =>
    ({ id, description: id, unit: "und", qty: { "la-fria": qty }, received: received === undefined ? undefined : { "la-fria": received }, links: code ? { "la-fria": { code, name: id } } : {} }) as unknown as OrderLine;
  const got = (code: string, received: number) => ({ branch: "la-fria" as const, code, received });
  // Two lines of one code add up; a line where nothing arrived is not waited for.
  const lines = [line("a", "1", 6), line("b", "1", 4), line("c", "2", 12, 0)];
  assert.deepEqual(pendingInAdn(lines, "la-fria", [got("1", 10)]), { checked: 1, pending: [] });
  assert.equal(pendingInAdn(lines, "la-fria", [got("1", 9)]).pending.length, 1);
  // Without a code ADN cannot be asked, so it is never taken as loaded.
  assert.equal(pendingInAdn([line("d", null, 1)], "la-fria", []).pending.length, 1);
});
