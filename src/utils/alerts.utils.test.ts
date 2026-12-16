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
const report = (...s: DayShift[]) => buildDayReport("Colón", "2026-12-03", s, { sales: [] });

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

const at = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00-04:00`);
const sales = (caja: number, ...horas: string[]) =>
  horas.map((h) => ({ caja, usuario: "103", hora: `${h}:00` }));
const withSales = (s: DayShift[], list: ReturnType<typeof sales>, history: DayShift[] = []) =>
  buildDayReport("La Fría", "2026-12-03", s, { sales: list, history: history.map((h) => h.balance) });
const morning = sales(1, "09:46", "11:00", "13:00", "15:00", "18:34");

test("shift opened after the sales", () =>
  assert.match(
    withSales([shift(1, 0, { open_at: at("18:54"), closed_at: at("20:20") })], morning),
    /🔴 Caja 1 .*turno sin ventas.*09:46 a 18:34/,
  ));
test("register selling with no shift at all", () =>
  assert.match(withSales([], morning), /🔴 Caja 1: 5 ventas sin turno.*usuario ADN 103/));
test("covered sales, grace and strays stay quiet", () => {
  const s = shift(1, 0, { open_at: at("09:50"), closed_at: at("18:30") });
  assert.doesNotMatch(withSales([s], [...morning, ...sales(1, "07:00", "21:00")]), /🔴/);
});
test("repeated shortages by the same cashier", () => {
  const s = shift(1, -30_000, { user_id: "u1" });
  assert.match(withSales([s], [], [s, s, s]), /3 faltantes en 7 días, suman 90\.000/);
  assert.doesNotMatch(withSales([s], [], [s, s]), /en 7 días/);
});

test("a shift left open on an earlier day is reported", () => {
  const old = shift(3, 0, { status: "OPEN", open_at: new Date("2026-11-30T14:26:00-04:00") }).balance;
  const text = buildDayReport("La Fría", "2026-12-03", [], { sales: [], forgotten: [old] });
  assert.match(text, /🟡 Caja 3 .*turno abierto desde 30-11/);
});

test("late shifts reconciled by this run are listed", () => {
  const opened = { open_at: new Date("2026-12-01T08:00:00-04:00") };
  const text = buildDayReport("Colón", "2026-12-03", [], {
    sales: [],
    recovered: [shift(1, 0, opened).balance, shift(2, -50_000, opened).balance],
  });
  assert.match(text, /🟡 Recuperado 01-12 · Caja 1 .*cuadra/);
  assert.match(text, /🔴 Recuperado 01-12 · Caja 2 .*faltan 50\.000/);
});

test("clean-shift rate uses the first check, from the new screen on", () => {
  const measured = (day: string, clean: boolean, extra: object = {}) =>
    shift(1, 0, {
      branch: "colon",
      open_at: new Date(`${day}T08:00:00-04:00`),
      first_check: { clean },
      ...extra,
    }).balance;
  const history = [
    measured("2026-12-11", true),
    measured("2026-12-12", false), // corrected later (diff 0 now), still counts as not clean
    measured("2026-12-10", false), // before the new screen
    measured("2026-12-12", false, { is_deleted: true }),
  ];
  const r = buildDayReport("Colón", "2026-12-12", [shift(1, 0)], { sales: [], history });
  assert.match(r, /Turnos limpios, 7 días: 50% \(1 de 2\) · antes 71% ▼/);
  assert.doesNotMatch(report(shift(1, 0)), /Turnos limpios/);
});

test("cashier's own answer about earlier sales reaches the administrator", () => {
  const no = report(shift(1, 0, { opening_sales: { from: at("14:23").toISOString(), mine: false } }));
  assert.match(no, /🟡 Caja 1 .*ventas anteriores de la caja \(desde 14:23\) no eran suyas/);
  assert.match(report(shift(1, 0, { opening_sales: { unchecked: true } })), /🟡 .*sin poder revisar las ventas anteriores/);
  assert.doesNotMatch(report(shift(1, 0, { opening_sales: { from: at("14:23").toISOString(), mine: true } })), /🟡/);
});

test("punto mismatch is reported once, on the register's last shift, naming everyone involved", () => {
  const mk = (id: string, name: string, open: string, pos: number, sys: number) =>
    shift(1, 0, { id, branch: "la-fria", open_at: at(open), closed_at: at(open), user_snapshot: { name, last_name: "X" }, money: { cop: { cash: 100_000, system: 100_000 }, usd: { cash1: 0, cash2: 0, cash3: 0, rate1: 0, rate2: 0, rate3: 0 }, bs: { pos, pos_system: sys, mobile: 0, mobile_system: 0 } } });
  const r = report(mk("a", "Ana", "08:00", 0, 73_168), mk("b", "Eva", "14:00", 100_000, 34_680));
  assert.match(r, /🔴 Caja 1 · Eva X: el punto falta Bs 7\.848 frente a ADN \(caja del día completo; turnos: Ana X, Eva X\)/);
  assert.equal((r.match(/el punto/g) ?? []).length, 1);
  assert.doesNotMatch(report(mk("a", "Ana", "08:00", 0, 73_168), mk("b", "Eva", "14:00", 107_848, 34_680)), /el punto/);
});
