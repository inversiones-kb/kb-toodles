import assert from "node:assert/strict";
import { test } from "node:test";
import { accountNamed, balanceOf, byCreditor, ledger, concepts, invoiceTotal, isOverdue, lookalike, paperDay, rateOf, spread, totalsOf, type Debt, type Payment } from "./debts";

const pay = (amount: number): Payment => ({ id: "p", amount, paid: null, date: "2027-01-01", note: "", by: "u" });
const debt = (over: Partial<Debt>): Debt => ({ id: "d", creditor: "Daniel", concept: "", amount: 100, currency: "USD", due: "", order_id: null, branch: null, created_at: "", payments: [], ...over });

test("balance, overdue and rate", () => {
  assert.equal(balanceOf(debt({ amount: 100.3, payments: [pay(0.1), pay(0.2)] })), 100);
  assert.equal(isOverdue(debt({ due: "2026-12-31" }), "2027-01-01"), true);
  assert.equal(isOverdue(debt({ due: "2027-01-01" }), "2027-01-01"), false);
  assert.equal(isOverdue(debt({ due: "2026-12-31", payments: [pay(100)] }), "2027-01-01"), false);
  assert.equal(rateOf(400000, 100), 4000);
  assert.equal(rateOf(100, 400000), 4000);
});

test("currencies are never added together; one creditor however it is typed", () => {
  const debts = [debt({}), debt({ creditor: "daniel ", currency: "COP", amount: 5000 }), debt({ creditor: "Ana", due: "2026-01-01" })];
  assert.deepEqual(totalsOf(debts), [{ currency: "USD", amount: 200 }, { currency: "COP", amount: 5000 }]);
  const groups = byCreditor(debts, "2027-01-01");
  assert.deepEqual(groups.map((g) => [g.name, g.debts.length, g.overdue]), [["Ana", 1, true], ["Daniel", 2, false]]);
});

test("invoice total: the written one, not a page's subtotal", () => {
  assert.equal(invoiceTotal([{ total_factura: 95, rows: 100 }]).amount, 95);
  assert.equal(invoiceTotal([{ total_factura: null, rows: 100 }]).amount, 100);
  assert.equal(invoiceTotal([{ total_factura: 60, rows: 60 }, { total_factura: 40, rows: 40 }]).amount, 100);
  assert.equal(invoiceTotal([{ total_factura: null, rows: 60 }, { total_factura: 100, rows: 40 }]).amount, 100);
});

test("a payment to the creditor takes the oldest first, in one currency", () => {
  const debts = [debt({ id: "new", date: "2026-12-20" }), debt({ id: "old", date: "2026-12-01", payments: [pay(40)] }), debt({ id: "cop", currency: "COP", date: "2026-01-01" })];
  assert.deepEqual(spread(debts, "USD", 90, 360000)!.map((p) => [p.debt.id, p.amount, p.handed]), [["old", 60, 240000], ["new", 30, 120000]]);
  assert.deepEqual(spread(debts, "USD", 10, null)!.map((p) => [p.debt.id, p.amount]), [["old", 10]]);
  assert.equal(spread(debts, "USD", 161, null), null);
});

test("invoice dates", () => {
  assert.equal(paperDay("15/12/2026"), "2026-12-15");
  assert.equal(paperDay("5-1-27"), "2027-01-05");
  assert.equal(paperDay("2026-12-03"), "2026-12-03");
  assert.equal(paperDay("diciembre"), "");
  assert.equal(paperDay("31/02/2026"), "");
});

test("the same paper twice", () => {
  const debts = [debt({ concept: "Factura 88", amount: 465 })];
  const paper = { creditor: "daniel", number: "", amount: 465, currency: "USD" as const };
  assert.ok(lookalike(debts, paper));
  assert.ok(lookalike(debts, { ...paper, number: "88", amount: 1 }));
  assert.equal(lookalike(debts, { ...paper, number: "8", amount: 1 }), undefined);
  assert.equal(lookalike(debts, { ...paper, creditor: "Ana" }), undefined);
});

test("concepts: hers first, then the usual, without repeats", () => {
  const list = concepts([{ concept: "Vidrios", created_at: "2026-01-01" }, { concept: "prestamo", created_at: "2026-02-01" }, { concept: "Factura 8", created_at: "2026-03-01" }]);
  assert.deepEqual(list.slice(0, 3), ["Préstamo", "Vidrios", "Mercancía"]);
});

test("the account as a notebook page: one payment is one line", () => {
  const part = (amount: number, id: string) => ({ ...pay(amount), id, at: "2027-01-02T10:00", date: "2027-01-02" });
  const lines = ledger([debt({ id: "a", date: "2026-12-01", payments: [part(100, "p1")] }), debt({ id: "b", date: "2026-12-05", payments: [part(20, "p2")] })]);
  assert.deepEqual(lines.map((l) => [l.kind, l.amount, l.parts?.length ?? 0]), [["payment", 120, 2], ["debt", 100, 0], ["debt", 100, 0]]);
});

test("the account she means", () => {
  const names = ["Daniel", "Boom de las Gorras", "Daniela"];
  assert.equal(accountNamed(names, "daniel"), "Daniel");
  assert.equal(accountNamed(names, "gorras"), "Boom de las Gorras");
  assert.equal(accountNamed(names, "dan"), undefined);
});
