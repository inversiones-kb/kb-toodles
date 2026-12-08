import assert from "node:assert/strict";
import test from "node:test";
import { sumCashRows, sumDollars } from "./cash-methods";

test("two rows of the same method add up instead of replacing each other", () => {
  const total = sumCashRows([
    { NOMBRE: "EFECTIVO BOLIVARES", MONTO: -264.8 },
    { NOMBRE: "EFECTIVO BOLIVARES", MONTO: 1020.01 },
    { NOMBRE: "BANCO EFECTIVO PESOS", MONTO: "4556900", MONTOOTRAMONEDA: 1549346 },
    { NOMBRE: "PUNTO DE VENTA", MONTO: 77723.96 },
    { NOMBRE: "ALGO NUEVO", MONTO: 5 },
  ]);
  assert.equal(total.efectivo_bs, 755.21);
  assert.equal(total.pesos, 4556900);
  assert.equal(total.punto, 77723.96);
  assert.equal(total.otros, 5);
});

test("counted dollars add up by rate across shifts", () => {
  const total = sumDollars([{ cash1: 0, rate1: 3000, cash2: 50, rate2: 3450, cash3: 100, rate3: 3500 }, { cash3: 100, rate3: 3500 }, undefined]);
  assert.deepEqual(total, { usd: 250, cop: 872500, rates: [{ rate: 3500, usd: 200 }, { rate: 3450, usd: 50 }] });
});
