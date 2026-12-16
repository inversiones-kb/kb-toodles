import { test } from "node:test";
import assert from "node:assert/strict";
import { closeReminderDue, closeWarnings, closingTime, firstUnclaimedSale } from "@/utils/checkout.utils";

test("first sale nobody claimed", () => {
  const sales = ["09:00:00", "07:46:16", "14:30:00"];
  assert.equal(firstUnclaimedSale(sales, []), "07:46:16");
  assert.equal(firstUnclaimedSale(sales, ["13:59:24"]), "14:30:00");
  assert.equal(firstUnclaimedSale(sales, ["20:00:00"]), null);
});

const at = (s: string) => new Date(`${s}-04:00`);

test("closing time stays on the opening day", () => {
  const open = at("2026-12-04T08:00:00");
  const sameDay = at("2026-12-04T19:00:00");
  assert.equal(closingTime(open, sameDay), sameDay);
  const nextDay = at("2026-12-05T07:50:00");
  assert.deepEqual(closingTime(open, nextDay), at("2026-12-04T23:59:59"));
  assert.deepEqual(closingTime(open, nextDay, [at("2026-12-04T14:00:00")]), at("2026-12-04T13:59:59"));
});

test("close reminder follows each store's evening", () => {
  assert.equal(closeReminderDue("colon", at("2026-12-04T18:45:00")), true);
  assert.equal(closeReminderDue("la-fria", at("2026-12-04T18:45:00")), false);
});

test("close warnings never carry ADN amounts", () => {
  const adn = { rowCount: 3, pos: 138040, mobile: 15980 };
  assert.deepEqual(closeWarnings(adn, { pos: 138040.02, mobile: 15980 }), []);
  const both = closeWarnings(adn, { pos: 0, mobile: 0 });
  assert.equal(both.length, 2);
  assert.doesNotMatch(both.join(), /\d/);
  assert.equal(closeWarnings({ rowCount: 0, pos: 0, mobile: 0 }, { pos: 0, mobile: 0 }).length, 1);
});

test("an earlier shift without lote gets no punto warning, pago movil still checked", () => {
  const adn = { rowCount: 3, pos: 73168, mobile: 1000 };
  assert.deepEqual(closeWarnings(adn, { pos: 0, mobile: 1000 }, true), []);
  assert.equal(closeWarnings(adn, { pos: 0, mobile: 0 }, true).length, 1);
});
