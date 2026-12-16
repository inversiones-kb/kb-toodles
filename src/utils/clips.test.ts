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

test("two registers on one camera closing close together merge into one clip", () => {
  const w = clipWindows([{ id: "a", checkout_number: 1, closed_at: at(22) }, { id: "b", checkout_number: 2, closed_at: at(22, 20) }], ch);
  assert.equal(w.length, 1);
  assert.deepEqual(w[0].balance_ids, ["a", "b"]);
  assert.equal(w[0].start.getTime(), at(21, 35).getTime());
  assert.equal(w[0].end.getTime(), at(22, 25).getTime());
});

test("far apart closings on one camera stay separate; other cameras are separate", () => {
  const w = clipWindows([
    { id: "a", checkout_number: 1, closed_at: at(14) },
    { id: "b", checkout_number: 2, closed_at: at(22) },
    { id: "c", checkout_number: 3, closed_at: at(22) },
  ], ch);
  assert.equal(w.length, 3);
});

test("a register with no camera is ignored", () => {
  assert.equal(clipWindows([{ id: "x", checkout_number: 4, closed_at: at(22) }], ch).length, 0);
});

test("parseWhen reads a bare time as Caracas and keeps explicit offsets", () => {
  assert.equal(parseWhen("2026-12-16 15:00").toISOString(), "2026-12-16T19:00:00.000Z");
  assert.equal(parseWhen("2026-12-16T15:00:00Z").toISOString(), "2026-12-16T15:00:00.000Z");
  assert.ok(Number.isNaN(parseWhen("hoy").getTime()));
});
