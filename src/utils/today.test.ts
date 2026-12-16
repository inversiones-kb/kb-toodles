import assert from "node:assert/strict";
import test from "node:test";
import { todayItems } from "./today";

const now = Date.parse("2026-12-07T12:00:00Z");
const ago = (days: number) => new Date(now - days * 864e5).toISOString();
const shift = (over: object) => ({
  id: "s1", branch: "la-fria" as const, checkout_number: 1, cashier: "Ana Pérez", status: "CHECKED",
  opened: "08:00", closed: "18:00", counted: 0, system: 0, bs_cop: 0, bank: [], diff: 0 as number | null, balanced: true as boolean | null, ...over,
});
const order = (over: object) => ({ id: "o1", ref: "7", supplier: "", status: "SENT", updated_at: ago(0), ...over });

test("nothing to do gives an empty list", () => {
  const shifts = [shift({ branch: "colon" })];
  assert.deepEqual(todayItems(shifts, [order({ sent_at: ago(2) })], "la-fria", now), []);
});

test("mismatched and unchecked registers, by branch, mismatches first", () => {
  const items = todayItems(
    [
      shift({ branch: "colon", checkout_number: 2, status: "PENDING", diff: null, balanced: null }),
      shift({ checkout_number: 3, diff: -12000, balanced: false }),
    ],
    [],
    "la-fria",
    now,
  );
  assert.deepEqual(items.map((i) => i.id), ["diff:la-fria", "open:colon"]);
  assert.match(items[0].detail, /Caja 3 \(Ana\): efectivo -\$12\.000/);
  assert.equal(items[0].shifts?.length, 1);
  assert.equal(items[1].href, "/colon/dashboard/cuadre-de-cajas/diario?date=2026-12-06");
});

test("orders: to rectify, late, with differences and stale drafts", () => {
  const items = todayItems(
    [],
    [
      order({ id: "a", status: "RECEIVED" }),
      order({ id: "b", status: "SENT", sent_at: ago(12) }),
      order({ id: "c", status: "RECTIFIED", diff_count: 2, rectified_at: ago(1) }),
      order({ id: "d", status: "RECTIFIED", diff_count: 2, rectified_at: ago(30) }), // old: forgotten
      order({ id: "e", status: "DRAFT", updated_at: ago(5) }),
    ],
    "colon",
    now,
  );
  assert.deepEqual(items.map((i) => i.id), ["differences", "rectify", "late", "drafts"]);
  assert.equal(items[0].href, "/colon/dashboard/pedidos/c");
});

test("the notification says what is urgent, with the mismatched registers", async () => {
  const { noticeOf } = await import("./today");
  const items = todayItems(
    [shift({ checkout_number: 4, diff: -22000, balanced: false })],
    [order({ id: "a", status: "RECEIVED" }), order({ id: "e", status: "DRAFT", updated_at: ago(5) })],
    "la-fria",
    now,
  );
  assert.deepEqual(noticeOf(items), { title: "Toodles: 2 pendientes", body: "La Fría: Caja 4 (Ana) efectivo -$22.000\n1 pedido por rectificar" });
  assert.match(noticeOf(items, 1).body, /y 1 más$/);
});

test("card terminal and mobile payments must match to the cent", async () => {
  const { computeBankDiffs } = await import("./reconciliation.utils");
  const balance = (bs: object) => ({ money: { bs } }) as never;
  assert.deepEqual(computeBankDiffs(balance({ pos: 192405.87, pos_system: 192405.88, mobile: 0, mobile_system: 0 })), []);
  const found = computeBankDiffs(balance({ pos: 100, pos_system: 100, mobile: 31280.97, mobile_system: 31279.98 }));
  assert.deepEqual(found.map((x) => x.label), ["Pago móvil"]);
  // A register whose cash is fine is still flagged for it.
  const [item] = todayItems([shift({ bank: found })], [], "la-fria", now);
  assert.equal(item.detail, "Caja 1 (Ana): pago móvil +Bs 0,99");
});

test("what to order shows per store with the out-of-stock count, and goes stale", () => {
  const at = new Date(now - 4 * 36e5).toISOString();
  const items = todayItems([], [], "la-fria", now, { "la-fria": { at, total: 1773, out: 1008, top: [{ name: "Juguetería", total: 156 }] }, colon: { at, total: 0, out: 0 } });
  assert.deepEqual(items.map((i) => i.title), ["La Fría: 1.773 por pedir (1.008 agotados)"]);
  assert.match(items[0].detail, /Primero: Juguetería 156/);
  assert.equal(items[0].href, "/la-fria/dashboard/por-pedir");
  const old = new Date(now - 40 * 36e5).toISOString();
  assert.deepEqual(todayItems([], [], "la-fria", now, { "la-fria": { at: old, total: 3, out: 1 } }), []);
});

test("punto of a register with several shifts is judged for the whole day", async () => {
  const { computeBankDiffs } = await import("./reconciliation.utils");
  const mk = (id: string, open: string, pos: number, sys: number) =>
    ({ id, branch: "la-fria", checkout_number: 1, status: "CHECKED", open_at: new Date(open), money: { bs: { pos, pos_system: sys, mobile: 0, mobile_system: 0 } } }) as never;
  const am = mk("a", "2026-12-14T11:24:00Z", 0, 73168);
  const pm = mk("b", "2026-12-14T18:38:00Z", 107848.01, 34680.01);
  assert.deepEqual(computeBankDiffs(am, [am, pm]), []);
  assert.deepEqual(computeBankDiffs(pm, [am, pm]), []);
  assert.equal(computeBankDiffs(am).length, 1); // alone it still shows
});

test("a punto shortage and a pago movil surplus that cancel are flagged as a possible cross", async () => {
  const { bankCrosses } = await import("./today");
  const s = (id: string, bank: { label: "Punto" | "Pago móvil"; diff: number }[]) => ({ id, branch: "la-fria", checkout_number: 1, cashier: "A B", bank }) as never;
  const crosses = bankCrosses([s("a", [{ label: "Punto", diff: -54740.01 }]), s("b", [{ label: "Pago móvil", diff: 55080.01 }]), s("c", [{ label: "Pago móvil", diff: 900 }])]);
  assert.equal(crosses.length, 1);
  assert.equal(Math.round(crosses[0].gap), 340);
  assert.equal(bankCrosses([s("a", [{ label: "Punto", diff: -50000 }]), s("b", [{ label: "Pago móvil", diff: 30000 }])]).length, 0);
});

test("punto of a register-day is not judged while another shift is still open or waiting for ADN", async () => {
  const { computeBankDiffs, dayPunto } = await import("./reconciliation.utils");
  const mk = (id: string, open: string, status: string, pos: number, sys: number, closed?: string) =>
    ({ id, branch: "la-fria", checkout_number: 1, status, open_at: new Date(open), closed_at: closed ? new Date(closed) : undefined, money: { bs: { pos, pos_system: sys, mobile: 0, mobile_system: 0 } } }) as never;
  const now = Date.parse("2026-12-16T20:00:00Z");
  const am = mk("a", "2026-12-16T11:00:00Z", "CHECKED", 0, 73168);
  const pmOpen = mk("b", "2026-12-16T18:00:00Z", "OPEN", 0, 0);
  assert.equal(dayPunto(am, [am, pmOpen], now)?.waiting, true);
  assert.deepEqual(computeBankDiffs(am, [am, pmOpen]), []);
  const old = mk("c", "2026-12-05T11:00:00Z", "PENDING", 0, 0, "2026-12-05T12:00:00Z");
  const amOld = mk("d", "2026-12-05T13:00:00Z", "CHECKED", 0, 500);
  assert.equal(dayPunto(amOld, [amOld, old], now)?.waiting, false); // a forgotten phantom stops blocking
});
