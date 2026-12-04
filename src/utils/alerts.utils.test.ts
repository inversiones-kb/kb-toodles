// Run: npx tsx --test src/utils/alerts.utils.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDayReport, type DayShift } from "./alerts.utils";

const shift = (caja: number, diff: number, extra: object = {}, noAdnData = false) =>
  ({
    noAdnData,
    balance: {
      checkout_number: caja,
      status: "CHECKED",
      total_expenses: 0,
      user_snapshot: { name: "Ana María", last_name: "<X> Pérez" },
      money: {
        cop: { cash: 100_000 + diff, system: 100_000 },
        usd: { cash1: 0, cash2: 0, cash3: 0, rate1: 0, rate2: 0, rate3: 0 },
        bs: {},
      },
      ...extra,
    },
  }) as unknown as DayShift;
const report = (...s: DayShift[]) => buildDayReport("Colón", "2026-12-03", s);

test("clean day still reports", () => assert.match(report(shift(1, 0)), /1 cuadran[\s\S]*Todo en orden/));
test("unoffset shortage is urgent, name escaped", () =>
  assert.match(report(shift(1, -52_000)), /🔴 Caja 1 · Ana &lt;X&gt;: faltan 52\.000/));
test("offsetting registers are review only", () => {
  const r = report(shift(1, 52_000), shift(2, -50_000));
  assert.doesNotMatch(r, /🔴/);
  assert.match(r, /se compensa/);
});
test("surplus, minor, open", () => {
  const r = report(shift(1, 30_000), shift(2, 5_000), shift(3, 0, { status: "OPEN" }));
  assert.match(r, /🟡 .*sobran 30\.000/);
  assert.match(r, /1 diferencia/);
  assert.match(r, /sin cerrar/);
});
test("counted money without ADN data is urgent", () =>
  assert.match(report(shift(1, 0, { status: "PENDING" }, true)), /🔴 .*ADN no tiene datos/));
test("adjustment shifts are ignored", () =>
  assert.match(report(shift(1, -900_000, { is_adjustment: true })), /Sin turnos/));
