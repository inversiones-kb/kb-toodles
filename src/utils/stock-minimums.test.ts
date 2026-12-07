import assert from "node:assert/strict";
import test from "node:test";
import { STOCK_RULES } from "../data/stockRules";
import { matchingRules, resolveMinimum } from "./stock-minimums";

const rules = STOCK_RULES["la-fria"]!;
const min = (code: string, name: string, price = 3000) => resolveMinimum({ code, name, price }, rules)?.min ?? null;

test("a group inside a department, with a fallback of 12 for the rest of papelería and ropa", () => {
  assert.equal(min("010531", "FOAMI ESCAR CARTA AMARILLO P1"), 20);
  assert.equal(min("010001", "LAPICEROS NEGROS X12 P6"), 100); // plural
  assert.equal(min("010002", "CUADERNO ARGOLLADO P8"), 12); // papelería outside a group falls back to 12
  assert.equal(min("090001", "SOMBRERO PLAYA P5"), 12); // ropa outside a group falls back to 12
});
test("departments with one number apply to everything in them", () => {
  assert.equal(min("020100", "BALDE PLASTICO P4"), 12);
  assert.equal(min("060100", "COLLAR PLATA P4"), 24);
  assert.equal(min("260100", "AUDIFONOS P9"), 6);
  assert.equal(min("180100", "ACETAMINOFEN P1"), null); // undefined department
});
test("the more specific phrase wins, then the earlier rule", () => {
  assert.equal(min("010700", "PAPEL BOND CARTA RESMA P20"), 200); // phrase beats "Papel" and "Resma"
  assert.equal(min("010701", "PAPEL CRESPON ROJO P1"), 20);
  assert.equal(min("010702", "POINTER MARC PERM ROJO REF-PM803 P2.5"), 24); // Pointer is listed before Marcadores
  assert.equal(min("010703", "PAQ MARC OFFI-ESCO TRAZO X12 P25"), 50);
});
test("price ranges split a group", () => {
  assert.equal(min("090100", "BOXER CABALLERO P6", 6000), 50);
  assert.equal(min("090101", "BOXER CABALLERO P12", 12000), 12);
  assert.equal(min("090200", "BLUSA DAMA P20", 20000), 24);
  assert.equal(min("090201", "BLUSA DAMA P35", 35000), 12);
});
test("conflicts are visible, not hidden", () => {
  const m = matchingRules({ code: "090300", name: "CONJ TOP+CACHETERO NIÑA P6", price: 6000 }, rules);
  // The department fallback always matches too, but last.
  assert.deepEqual(m.map((x) => x.rule.label), ["Conjuntos", "Cachetero", "Ropa (resto)"]);
});
test("a franelilla is not a franela", () => {
  assert.equal(min("090400", "FRANELILLA BEBE P3"), 12);
  assert.deepEqual(matchingRules({ code: "090400", name: "FRANELILLA BEBE P3", price: 3000 }, rules).map((x) => x.rule.label), ["Franelilla", "Ropa (resto)"]);
});

test("below the minimum, only products a reception note brought in recently", async () => {
  const { belowMinimum } = await import("./stock-minimums");
  const now = new Date("2026-12-06T12:00:00Z").getTime();
  const p = (code: string, name: string, stock: number, entry_date: string | null) => ({ code, name, price: 3000, stock, entry_date });
  const rows = belowMinimum(
    [
      p("010531", "FOAMI ESCAR CARTA AMARILLO P1", 5, "2026-11-01"), // below 20, active
      p("010532", "FOAMI ESCAR CARTA AZUL P1", 25, "2026-11-01"), // enough
      p("010533", "FOAMI ESCAR CARTA ROJO P1", 0, "2026-05-01"), // below, last entry 7 months ago
      p("010534", "FOAMI ESCAR CARTA VERDE P1", 2, null), // never received
      p("020001", "BALDE P4", 3, "2026-06-10"), // hogar: 12, active (6 months back is 2026-06-06)
    ],
    rules,
    { now },
  );
  assert.deepEqual(rows.map((r) => [r.product.code, r.min, r.missing]), [["010531", 20, 15], ["020001", 12, 9]]);
  // A product that sells but was never reordered is active too.
  const sold = belowMinimum([p("010534", "FOAMI ESCAR CARTA VERDE P1", 2, null), p("010535", "FOAMI ESCAR CARTA GRIS P1", 2, null)], rules, { now, bySales: false, sales: { "010534": { n: 3, u: 3 }, "010535": { n: 2, u: 2 } } });
  assert.deepEqual(sold.map((r) => r.product.code), ["010534"]);
  const all = belowMinimum([p("010533", "FOAMI ESCAR CARTA ROJO P1", 0, "2026-05-01")], rules, { now, includeInactive: true });
  assert.equal(all.length, 1);
});

test("an exception wins over the rules: excluded products leave, own minimums replace the rule's", async () => {
  const { belowMinimum } = await import("./stock-minimums");
  const now = new Date("2026-12-06T12:00:00Z").getTime();
  const p = (code: string, name: string, stock: number) => ({ code, name, price: 3000, stock, entry_date: "2026-11-01" });
  const items = [p("010001", "PORTA LAPIZ OSO P3", 5), p("010002", "LAPIZ GRAFITO P1", 5), p("010003", "LAPIZ COLOR P2", 40)];
  const overrides = { "010001": { exclude: true }, "010003": { min: 60 } };
  const rows = belowMinimum(items, rules, { now, overrides });
  assert.deepEqual(rows.map((r) => [r.product.code, r.min]), [["010002", 100], ["010003", 60]]);
  assert.equal(belowMinimum(items, rules, { now, overrides, showExcluded: true }).length, 3);
});

test("minimum from sales: three weeks of the weekly pace, never below 2, only with enough sales", async () => {
  const { belowMinimum, salesMinimum } = await import("./stock-minimums");
  assert.equal(salesMinimum(26, 6), 3); // 26 units in ~26 weeks = 1/week -> 3
  // 26 units but out of stock half of the window: it sold in 13 weeks -> 2/week -> 6
  assert.equal(salesMinimum(26, 6, 91), 6);
  // almost always out: the pace is not inflated beyond 4 weeks of stock
  assert.equal(salesMinimum(8, 6, 175), 6);
  assert.equal(salesMinimum(1, 6), 2); // floor
  assert.equal(salesMinimum(8600, 6), 991); // papel bond sold by the sheet
  const now = new Date("2026-12-06T12:00:00Z").getTime();
  const p = (code: string, name: string, stock: number) => ({ code, name, price: 3000, stock, entry_date: "2026-11-01" });
  const rows = belowMinimum(
    [p("020001", "BALDE P4", 2), p("020002", "VASO P2", 2), p("020003", "PLATO P1", 2)],
    rules,
    { now, sales: { "020001": { n: 40, u: 26 }, "020002": { n: 2, u: 2 }, "020003": { n: 40, u: 260 } } },
  );
  // 020001 sells 1/week -> min 3 (2 < 3, listed, rule would say 12); 020002 too few sales -> the rule's 12; 020003 sells 10/week -> 30
  assert.deepEqual(rows.map((r) => [r.product.code, r.min, r.source]), [["020001", 3, "ventas"], ["020002", 12, "regla"], ["020003", 30, "ventas"]]);
  assert.equal(belowMinimum([p("020001", "BALDE P4", 2)], rules, { now, bySales: false, sales: { "020001": { n: 40, u: 26 } } })[0].min, 12);
});

test("season: a group that sold 2x more in the coming weeks last year doubles the pace; little history changes nothing", async () => {
  const { belowMinimum, seasonIndexes, salesMinimum } = await import("./stock-minimums");
  assert.equal(salesMinimum(26, 6, 0, 3, 2), 6); // 1/week x2 x3 weeks
  const now = new Date("2026-12-06T12:00:00Z").getTime();
  const p = (code: string, name: string, stock: number) => ({ code, name, price: 3000, stock, entry_date: "2026-11-01" });
  // Hogar (02): base 260 units in 26 weeks = 10/week; the 6 coming weeks sold 120 = 20/week -> x2. Juguetería (03): base too small -> x1.
  const items = [p("020001", "BALDE P4", 1), p("020002", "VASO P2", 1), p("030001", "CARRO P3", 1)];
  const sales = {
    "020001": { n: 40, u: 26, f: 120, b: 260 },
    "020002": { n: 40, u: 26 },
    "030001": { n: 40, u: 26, f: 50, b: 20 },
  };
  const { index, keyOf } = seasonIndexes(items, sales, rules);
  assert.equal(index.get(keyOf(items[0])), 2);
  assert.equal(index.get(keyOf(items[2])), 1);
  const rows = belowMinimum(items, rules, { now, sales });
  const by = Object.fromEntries(rows.map((r) => [r.product.code, r]));
  assert.equal(by["020001"].min, 6); // 1/week x2 x3
  assert.equal(by["030001"].min, 3); // no season
  assert.equal(by["020001"].desired, 12); // 6 weeks x 1/week x 2
  assert.equal(belowMinimum(items, rules, { now, sales, seasonal: false }).find((r) => r.product.code === "020001")!.min, 3);
});
