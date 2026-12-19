import { test } from "node:test";
import assert from "node:assert/strict";
import { baseStatus, baseTotal, EMPTY_BASE } from "@/utils/cash-base";

test("base count", () => {
  const full = { b2000: 25, b5000: 10, b10000: 20, b20000: 7, coins: 60000 };
  assert.equal(baseTotal(full), 500_000);
  assert.equal(baseTotal({ ...full, b50000: 2 }), 600_000); // a shift saved before the 50.000 field still counts as 0 of them
  assert.equal(baseTotal(full), baseTotal({ ...full, b50000: 0 }));
  assert.equal(baseStatus(500_000).ok, true);
  assert.match(baseStatus(562_900).text, /sobran 62\.900/);
  assert.match(baseStatus(480_000).text, /faltan 20\.000/);
  assert.equal(baseStatus(baseTotal(EMPTY_BASE)).ok, false);
});

import { countTotal, planBase } from "@/utils/cash-base";

test("planBase: exact 500.000, owner rules", () => {
  // example: coins 18.500, 10x2.000, 6x5.000 = 68.500 fixed, plenty of 10.000/20.000
  const r = planBase({ b2000: 10, b5000: 6, b10000: 40, b20000: 30, b50000: 2, coins: 18500 });
  assert.equal(r.exact, true);
  assert.equal(baseTotal(r.keep), 500_000);
  assert.equal(r.keep.b50000, 0);
  assert.equal(baseTotal(r.sale) + 500_000, 18500 + 20000 + 30000 + 400000 + 600000 + 100000);
  assert.equal(2000 * r.sale.b2000 + 5000 * r.sale.b5000 + r.sale.coins, 8500); // only the odd 8.500 leaves (2.000 bills before coins)
  assert.equal(r.keep.b10000 * 10000, r.keep.b20000 * 20000); // half and half when it divides
});

test("planBase: lacks 10.000 -> 20.000 first, then 50.000", () => {
  const r = planBase({ b2000: 0, b5000: 0, b10000: 0, b20000: 5, b50000: 10, coins: 0 });
  assert.equal(r.exact, true);
  assert.equal(baseTotal(r.keep), 500_000);
  assert.deepEqual([r.keep.b20000, r.keep.b50000], [5, 8]); // 5x20.000 + 8x50.000
});

test("planBase: always keeps at least 3 of 10.000 and 20.000; coins stay, 5.000/2.000 go to sales", () => {
  const r = planBase({ b2000: 100, b5000: 100, b10000: 10, b20000: 10, b50000: 0, coins: 50000 });
  assert.equal(r.exact, true);
  assert.equal(baseTotal(r.keep), 500_000);
  assert.ok(r.keep.b10000 >= 3 && r.keep.b20000 >= 3);
  assert.ok(r.sale.coins === 0 || r.sale.b5000 > 0); // coins leave last
});

test("planBase: not enough cash", () => {
  const r = planBase({ b2000: 5, b5000: 5, b10000: 5, b20000: 5, b50000: 0, coins: 0 });
  assert.equal(r.exact, false);
  assert.equal(r.short, 500_000 - baseTotal({ b2000: 5, b5000: 5, b10000: 5, b20000: 5 }));
});

test("planBase: 100.000 bills go to sales while the smaller pieces can make the base", () => {
  const have = { b2000: 10, b5000: 6, b10000: 40, b20000: 30, b50000: 2, b100000: 7, coins: 18500 };
  const r = planBase(have);
  assert.equal(r.keep.b100000, 0);
  assert.equal(r.sale.b100000, 7);
  assert.equal(baseTotal(r.keep), 500_000);
  assert.equal(countTotal(have) - countTotal(r.keep), countTotal(r.sale)); // sales = counted - base
});

test("planBase: one 100.000 stays in the base only when the smaller pieces fall short", () => {
  // Friday case: smaller pieces 447.400 (< 500.000) and four 100.000
  const have = { b2000: 6, b5000: 1, b10000: 1, b20000: 0, b50000: 5, b100000: 4, coins: 170400 };
  const r = planBase(have);
  assert.equal(r.exact, true);
  assert.equal(r.keep.b100000, 1);
  assert.equal(r.sale.b100000, 3);
  assert.equal(baseTotal(r.keep), 500_000);
  assert.equal(countTotal(have) - countTotal(r.keep), countTotal(r.sale));
  // not even with one 100.000 (smaller pieces under 400.000): still short, the 100.000 stay out of the base
  const s = planBase({ b2000: 5, b5000: 5, b10000: 5, b20000: 0, b50000: 0, b100000: 3, coins: 100000 });
  assert.equal(s.exact, false);
  assert.equal(s.keep.b100000, 0);
});

test("planBase: fixed part just under the base still keeps 3 of 10.000 and 20.000", () => {
  // 430.000 fixed (coins 30.000 + 80x5.000): without the 3+3 rule nothing would need to leave
  const r = planBase({ b2000: 0, b5000: 80, b10000: 10, b20000: 10, b50000: 0, coins: 30000 });
  assert.equal(baseTotal(r.keep), 500_000);
  assert.ok(r.keep.b10000 >= 3 && r.keep.b20000 >= 3);
  assert.equal(r.keep.coins, 30000); // coins never leave while a bill can
});

test("planBase: coins that must leave are only the odd part", () => {
  const r = planBase({ b2000: 10, b5000: 10, b10000: 5, b20000: 5, b50000: 5, b100000: 10, coins: 32700 });
  assert.equal(r.exact, true);
  assert.equal(r.sale.coins % 1000, 700); // 700 cannot be made with bills, the rest of the coins stay
  assert.ok(r.sale.coins === 700);
});
