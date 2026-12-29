import assert from "node:assert/strict";
import { test } from "node:test";
import { payrollAlerts } from "./payroll-alerts";

const day = (o: object) => ({ employee_id: "e1", name: "Ana Pérez", branch: "colon", date: "2026-12-10", status: "PRESENT", leave: "21:00", ...o });

test("an unjustified absence alerts; a justified one does not", () => {
  const a = payrollAlerts([day({ status: "ABSENT" }), day({ employee_id: "e2", name: "Luis", status: "ABSENT", justified: true })], [], "2026-12-12");
  assert.equal(a.length, 1);
  assert.match(a[0].title, /1 falta sin justificar/);
  assert.match(a[0].detail, /Ana/);
});

test("money that does not match alerts until the admin reviews it", () => {
  assert.equal(payrollAlerts([day({ cash_diff: -5000 })], [], "2026-12-12")[0].id, "cash:colon");
  assert.equal(payrollAlerts([day({ cash_diff: -5000, cash_reviewed: true })], [], "2026-12-12").length, 0);
  assert.equal(payrollAlerts([day({ cash_diff: 0 })], [], "2026-12-12").length, 0);
});

test("late three times in 15 days is a pattern; within the tolerance does not count", () => {
  const late = ["2026-12-01", "2026-12-05", "2026-12-09"].map((date) => day({ date, late_min: 45 }));
  assert.equal(payrollAlerts(late, [], "2026-12-12")[0].id, "late:colon");
  assert.equal(payrollAlerts(late.slice(0, 2), [], "2026-12-12").length, 0);
  assert.equal(payrollAlerts(["2026-12-01", "2026-12-05", "2026-12-09"].map((date) => day({ date, late_min: 20 })), [], "2026-12-12").length, 0);
});

test("a recent incident alerts, an old one does not", () => {
  const ev = (date: string) => ({ employee_id: "e1", name: "Ana Pérez", branch: "colon", date, type: "INCIDENT", note: "discusión con un cliente" });
  assert.equal(payrollAlerts([], [ev("2026-12-11")], "2026-12-12").length, 1);
  assert.equal(payrollAlerts([], [ev("2026-11-20")], "2026-12-12").length, 0);
});

test("bonus suggestions not yet reviewed show in Hoy; reviewed ones do not", () => {
  const ev = (reviewed_at?: string) => ({ employee_id: "e1", name: "Ana Pérez", branch: "la-fria", date: "2026-12-10", type: "BONUS_SUGGESTION", note: "Descargó un camión", reviewed_at });
  const open = payrollAlerts([], [ev()], "2026-12-16").find((i) => i.id === "bonus:la-fria");
  assert.match(open!.title, /1 sugerencia de bono sin revisar/);
  assert.match(open!.href, /nomina\/quincena$/);
  assert.equal(payrollAlerts([], [ev("2026-12-16T10:00:00Z")], "2026-12-16").some((i) => i.id.startsWith("bonus:")), false);
});

test("a past day with an arrival and no exit alerts; today and closed days do not", () => {
  const a = payrollAlerts([day({ leave: undefined }), day({ employee_id: "e2", leave: undefined, date: "2026-12-12" }), day({ employee_id: "e3", leave: undefined, status: "ABSENT", justified: true })], [], "2026-12-12");
  assert.equal(a.length, 1);
  assert.equal(a[0].id, "noexit:colon");
  assert.match(a[0].title, /1 día sin salida/);
  assert.match(a[0].detail, /Ana/);
});
