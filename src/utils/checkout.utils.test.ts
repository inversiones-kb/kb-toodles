import { test } from "node:test";
import assert from "node:assert/strict";
import { firstUnclaimedSale } from "@/utils/checkout.utils";

test("first sale nobody claimed", () => {
  const sales = ["09:00:00", "07:46:16", "14:30:00"];
  assert.equal(firstUnclaimedSale(sales, []), "07:46:16");
  assert.equal(firstUnclaimedSale(sales, ["13:59:24"]), "14:30:00");
  assert.equal(firstUnclaimedSale(sales, ["20:00:00"]), null);
});
