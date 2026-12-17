import assert from "node:assert/strict";
import { test } from "node:test";
import { clipWindows, parseWhen } from "./clips";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 16, h, m));
const ch = { 1: 4, 2: 4, 3: 5, 5: 9 };

test("one mismatched shift: its last 25 minutes plus five minutes", () => {
  const [w] = clipWindows([{ id: "a", checkout_number: 1, closed_at: at(22) }], ch);
  assert.equal(w.channel, 4);
  assert.equal(w.start.getTime(), at(21, 35).getTime());
  assert.equal(w.end.getTime(), at(22, 5).getTime());
});

test("two registers on one camera each get their own clip, even if the windows overlap", () => {
  const w = clipWindows([{ id: "a", checkout_number: 1, closed_at: at(22) }, { id: "b", checkout_number: 2, closed_at: at(22, 20) }], ch);
  assert.equal(w.length, 2);
  assert.deepEqual(w.map((x) => x.balance_ids), [["a"], ["b"]]);
  assert.equal(w[1].start.getTime(), at(21, 55).getTime());
  assert.equal(w[1].end.getTime(), at(22, 25).getTime());
});

test("a register with no camera is ignored", () => {
  assert.equal(clipWindows([{ id: "x", checkout_number: 4, closed_at: at(22) }], ch).length, 0);
});

test("parseWhen reads a bare time as Caracas and keeps explicit offsets", () => {
  assert.equal(parseWhen("2026-12-16 15:00").toISOString(), "2026-12-16T19:00:00.000Z");
  assert.equal(parseWhen("2026-12-16T15:00:00Z").toISOString(), "2026-12-16T15:00:00.000Z");
  assert.ok(Number.isNaN(parseWhen("hoy").getTime()));
});

import { expenseWindow, wantsAutoClip } from "./clips";

test("expense: 10 minutes before and 3 after on its register's camera; none without camera", () => {
  const w = expenseWindow({ checkout_number: 3, created_at: at(15) }, ch)!;
  assert.equal(w.channel, 5);
  assert.equal(w.start.getTime(), at(14, 50).getTime());
  assert.equal(w.end.getTime(), at(15, 3).getTime());
  // the cashier said the money left 15 minutes ago: the window starts that much earlier
  assert.equal(expenseWindow({ checkout_number: 3, created_at: at(15), money_out_min_ago: 15 }, ch)!.start.getTime(), at(14, 35).getTime());
  assert.equal(expenseWindow({ checkout_number: 4, created_at: at(15) }, ch), null);
});

test("expense: automatic clip from 100.000 pesos up, never other currencies", () => {
  assert.equal(wantsAutoClip({ amount: 100000, currency: "COP" }), true);
  assert.equal(wantsAutoClip({ amount: 99999, currency: "COP" }), false);
  assert.equal(wantsAutoClip({ amount: 500000, currency: "BS" }), false);
});
