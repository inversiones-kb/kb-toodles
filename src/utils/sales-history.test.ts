import assert from "node:assert/strict";
import test from "node:test";
import { dayOfWeek, deriveSales, replaceOut, replaceSales, weekOfDay } from "./sales-history";

test("weeks start on Monday and round-trip", () => {
  assert.equal(dayOfWeek(weekOfDay("2026-12-07")), "2026-12-07"); // a Monday
  assert.equal(weekOfDay("2026-12-13"), weekOfDay("2026-12-07")); // Sunday, same week
  assert.equal(weekOfDay("2026-12-14"), weekOfDay("2026-12-07") + 1);
});

test("replacing recent weeks keeps older ones, drops stale ones and prunes", () => {
  const e = { h: [10, 5, 2, 20, 7, 3, 21, 1, 1] }; // weeks 10, 20, 21
  const next = replaceSales(e, 20, [[21, 4, 2]], 5)!;
  assert.deepEqual(next.h, [10, 5, 2, 21, 4, 2]); // week 20 vanished (no new row), 21 replaced
  assert.equal(replaceSales(e, 20, [], 15), null); // 10 pruned, 20-21 replaced by nothing: empty
  assert.deepEqual(replaceSales(e, 20, [[20, 1, 1]], 15)!.h, [20, 1, 1]); // 10 pruned
  assert.equal(replaceSales({ h: [10, 5, 2] }, 20, [], 15), null); // nothing left
});

test("out-of-stock days replace their range without touching sales", () => {
  const e = { h: [30, 5, 2], o: [10, 3, 28, 4] };
  const next = replaceOut(e, 25, [[29, 6]], 0)!;
  assert.deepEqual(next.o, [10, 3, 29, 6]);
  assert.deepEqual(next.h, [30, 5, 2]);
});

test("deriveSales sums the last 26 weeks and last year's season", () => {
  const now = 200;
  const e = { h: [now - 30, 99, 9, now - 25, 10, 2, now, 5, 1, now - 52, 8, 1, now - 60, 4, 1], o: [now - 3, 6] };
  const s = deriveSales(e, now)!;
  assert.deepEqual([s.u, s.n, s.o], [15, 3, 6]); // weeks now-25 and now; the one 30 weeks ago is out
  assert.deepEqual([s.f, s.b], [8, 4]); // a year ago: 8 in the 6 weeks, 4 in the 26 before
  assert.equal(deriveSales({ h: [now - 40, 3, 1] }, now), null); // no sales in the window
});

test("an entry survives being stored as one string", async () => {
  const { decodeEntry, encodeEntry } = await import("./sales-history");
  const e = { h: [10, 2.5, 1, 11, 4, 2], o: [10, 3] };
  assert.deepEqual(decodeEntry(encodeEntry(e)), e);
  assert.deepEqual(decodeEntry(encodeEntry({ h: [10, 1, 1] })), { h: [10, 1, 1] });
  assert.deepEqual(decodeEntry(encodeEntry({ h: [] as number[], o: [5, 2] })), { h: [], o: [5, 2] });
});

test("weeks with no sales in the whole branch do not water down the pace", async () => {
  const { deadWeeks, deriveSales: derive } = await import("./sales-history");
  const now = 200;
  // Two products selling every week of the last 26, except weeks 180-183, when nothing at all was registered.
  const h: number[] = [];
  for (let w = now - 25; w <= now; w++) if (w < 180 || w > 183) h.push(w, 10, 10);
  const history = { a: { h }, b: { h: [...h] } };
  const dead = deadWeeks(history, now);
  assert.deepEqual([...dead].sort(), [180, 181, 182, 183]);
  assert.equal(derive(history.a, now, dead)!.o, 28); // those 4 weeks count as days without sales
  assert.equal(derive(history.a, now)!.o, 0);
});

test("closed weeks are not counted twice with out-of-stock days, nor are their sales", async () => {
  const { deriveSales: derive } = await import("./sales-history");
  const now = 200;
  const dead = new Set([180, 181]);
  // Out of stock for 21 days from week 179: 14 of them fall in the closed weeks.
  const s = derive({ h: [178, 10, 1, 180, 3, 1, 190, 10, 1], o: [179, 21] }, now, dead)!;
  assert.equal(s.o, 14 + 7); // 2 closed weeks + the 7 days out while open
  assert.equal(s.u, 20); // the 3 units of a closed week are left out
});
