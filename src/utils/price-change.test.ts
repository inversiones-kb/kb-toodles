import assert from "node:assert/strict";
import test from "node:test";
import { linkIndex } from "./link-index";
import { distinctProducts, planPrice } from "./price-change";

const factors = { cop: 0.34, usd: 1400 };
const now = { cop: 10000, p: 3400, usd: 2.43, name: "SLIME + MUÑECO P10" };

test("writes ADN's three columns and the price code in the name", () => {
  assert.deepEqual(planPrice(now, factors, 12500), { after: { cop: 12500, p: 4250, usd: 3.04, name: "SLIME + MUÑECO P12.5" } });
  assert.deepEqual(planPrice({ ...now, name: "SLIME SIN CODIGO" }, factors, 700), { after: { cop: 700, p: 238, usd: 0.17, name: "SLIME SIN CODIGO P700" }, nameNote: "El nombre no tenía código P: lo agregué al final. Revísalo." });
});

test("refuses what should not be written", () => {
  for (const price of [0, -100, 3550, 20_000_000, 10000]) assert.ok("problem" in planPrice(now, factors, price), String(price));
  assert.ok("problem" in planPrice({ ...now, p: 33_600_000 }, factors, 12000));
});

test("the same code in the other store is another product unless linked", () => {
  const links = linkIndex([{ codes: { "la-fria": "030135", colon: "030143" } }]);
  const slime = { branch: "la-fria" as const, code: "030135", name: "SLIME + MUÑECO P8.5" };
  const car = { branch: "colon" as const, code: "030135", name: "COCHE 3 RUEDA P33.6" };
  const twin = { branch: "colon" as const, code: "030143", name: "SLIME + MUÑECO P8" };
  assert.equal(distinctProducts([car, slime], links).length, 2);
  assert.equal(distinctProducts([slime, twin], links).length, 1);
  // Nobody decided yet: the same name is taken as the same product.
  assert.equal(distinctProducts([slime, twin], new Map()).length, 1);
});

test("a received order asks prices only for what arrived, has a code and a price", async () => {
  const { pricesFromOrder } = await import("./price-change");
  const l = (over: object) => ({ id: "1", description: "X", group: "g", links: { colon: { code: "010001", name: "REGLA P3" } }, qty: { colon: 10 }, unit: "und", price: 3500, note: "", ...over }) as never;
  const { wanted, withoutPrice } = pricesFromOrder([l({}), l({ price: undefined }), l({ received: { colon: 0 } }), l({ links: {} })]);
  assert.deepEqual(wanted.map((w) => [w.branch, w.code, w.price]), [["colon", "010001", 3500]]);
  assert.equal(withoutPrice, 1); // arrived with a code but no price: counted, not guessed
});
