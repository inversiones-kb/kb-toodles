import assert from "node:assert/strict";
import { test } from "node:test";
import type { Line } from "../lib/payroll-period";
import { payRows, payText } from "./pay-explain";

const line: Line = {
  id: "a", name: "Ana Pérez", shift: "FULL", salary: 1_600_000, base: 800_000, dayValue: 53_333, absentDays: 1, extraDays: 0, bonuses: 100_000, deductions: 0, net: 846_667,
  unmarked: [], absences: [{ date: "2026-12-18", paid: false, justified: false }], extras: [], partials: [],
  events: [{ date: "2026-12-20", type: "BONUS", amount: 100_000, note: "buen trabajo" }],
};

test("the rows add up to the net and the text says where each amount comes from", () => {
  const rows = payRows(line);
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), line.net);
  const text = payText(line, "2026-12-16", "2026-12-31");
  assert.match(text, /15 días/);
  assert.match(text, /1 falta/);
  assert.match(text, /buen trabajo/);
  // a person whose day value rounds: the rows still end at the net, with a rounding row
  const odd = payRows({ ...line, base: 46_666, net: 46_667, absences: [], events: [] });
  assert.equal(odd.reduce((s, r) => s + r.amount, 0), 46_667);
  assert.match(text, /Neto de la quincena: \$846\.667/);
});

test("an advance already handed out is a row that lowers what is left to pay, and the rows still reach the net", () => {
  const withAdvance: Line = { ...line, advances: 300_000, net: line.net - 300_000, events: [...line.events, { date: "2026-12-31", type: "ADVANCE", amount: 300_000, note: "entregado a las 2 pm" }] };
  const rows = payRows(withAdvance);
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), withAdvance.net);
  assert.ok(rows.some((r) => r.label === "Adelanto ya entregado" && r.amount === -300_000));
});
