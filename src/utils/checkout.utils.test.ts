import { test } from "node:test";
import assert from "node:assert/strict";
import { closeReminderDue, closingTime, firstUnclaimedSale } from "@/utils/checkout.utils";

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
