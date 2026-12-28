import assert from "node:assert/strict";
import test from "node:test";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { conflictOf, currencyFor, invoiced, sayQty, searchWords, statedClash, type InvoiceRow } from "./invoice-match";

const line = (unit: string, qty: number, extra: Partial<OrderLine> = {}) => ({ id: "l", description: "x", unit, qty: { "la-fria": qty }, links: {}, group: "", note: "", ...extra }) as OrderLine;
const row = (cantidad: number, unidad: string, total: number | null, piezas: number | null = null): InvoiceRow => ({ invoice: "i", id: "r", descripcion: "x", cantidad, unidad, piezas, total, line: "l", how: null });

test("a dozen ordered and twelve units invoiced are the same quantity", () => {
  const got = invoiced(line("doc", 1), [row(12, "und", 6)], 3600);
  assert.deepEqual(got, { qty: 1, cost: 21600 });
  assert.equal(conflictOf(line("doc", 1), "la-fria", got as { qty: number; cost: number }).askQty, false);
});

test("two rows of one product add up, and a different cost is a conflict", () => {
  const got = invoiced(line("und", 12, { cost: 1000 }), [row(6, "und", 2), row(4, "und", 2)], 3600) as { qty: number; cost: number };
  assert.deepEqual(got, { qty: 10, cost: 1440 });
  const c = conflictOf(line("und", 12, { cost: 1000 }), "la-fria", got);
  assert.equal(c.askQty, true);
  assert.equal(c.askCost, true);
});

test("a box with no piece count is asked for, never guessed", () => {
  assert.deepEqual(invoiced(line("und", 24), [row(1, "caja", 10)], 1), { missing: "row" });
  assert.deepEqual(invoiced(line("und", 24), [row(1, "caja", 10, 24)], 1), { qty: 24, cost: 0 });
  assert.deepEqual(invoiced(line("paq", 2), [row(20, "und", 10)], 1), { missing: "line" });
});

test("whole quantities keep their unit, the rest are single units", () => {
  assert.equal(sayQty(2, "doc", 12), "2 doc");
  assert.equal(sayQty(0.5, "doc", 12), "6 und");
  assert.equal(sayQty(2.5, "doc", 12), "30 und");
  assert.equal(sayQty(3, "und", 1), "3 und");
});

test("prices in the thousands are pesos whatever the model said", () => {
  assert.equal(currencyFor("USD", [6000, 12000, null]), "COP");
  assert.equal(currencyFor("USD", [6, 12.5]), "USD");
  assert.equal(currencyFor("pesos", [6]), "COP");
});

test("an invoice row is searched without its packaging words", () => {
  assert.equal(searchWords("Doc lentes nata."), "lentes nata");
  assert.equal(searchWords("Pist Agua x24"), "Pist Agua");
});

test("a row whose unit price does not give its total is flagged, a price per piece is not", () => {
  assert.equal(statedClash(4, 3000, 15000, null), 3000);
  assert.equal(statedClash(3, 6000, 18000, null), null);
  assert.equal(statedClash(0.5, 12000, 72000, 12), null);
  assert.equal(statedClash(2, null, 8000, null), null);
});
