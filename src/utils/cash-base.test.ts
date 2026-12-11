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
