import assert from "node:assert/strict";
import { test } from "node:test";
import { dayValue, effectiveSalary, isLate, minutesLate, quincenaDates, quincenaPay } from "./payroll";

test("day value is the monthly salary over 30", () => assert.equal(dayValue(600_000), 20_000));

test("lateness counts from the shift start, with 30 minutes of tolerance", () => {
  assert.equal(minutesLate("MORNING", "07:50"), 30);
  assert.equal(minutesLate("AFTERNOON", "13:40"), 0);
  assert.equal(isLate("MORNING", "07:50"), false);
  assert.equal(isLate("MORNING", "07:51"), true);
  assert.equal(isLate("AFTERNOON", "14:30"), true);
});

test("quincena dates: 1-15 and 16 to the end, any month length", () => {
  assert.equal(quincenaDates(2026, 12, 1).length, 15);
  assert.equal(quincenaDates(2026, 12, 2).length, 16);
  assert.equal(quincenaDates(2027, 2, 2).length, 13);
  assert.equal(quincenaDates(2026, 12, 2)[0], "2026-12-16");
});

test("quincena pay: half the salary, minus unpaid absences, plus busy-season rest days, bonuses and deductions", () => {
  const dates = quincenaDates(2026, 12, 1);
  const marks = [
    { date: "2026-12-02", status: "ABSENT" as const },
    { date: "2026-12-03", status: "ABSENT" as const, paid: true }, // justified and paid by the admin
    { date: "2026-12-07", status: "REST" as const },
    { date: "2026-12-14", status: "WORKED_REST" as const },
  ];
  const p = quincenaPay(1_400_000, dates, marks, 50_000, 10_000);
  assert.equal(p.base, 700_000);
  assert.equal(p.absentDays, 1);
  assert.equal(p.extraDays, 1);
  assert.equal(p.net, 700_000 - 46_667 + 46_667 + 50_000 - 10_000);
  assert.equal(p.unmarked.length, 11);
});

import { cashDiff } from "./payroll";
test("cash: what they leave with must be what they came with minus their expenses", () => {
  assert.deepEqual(cashDiff(50_000, [5_000, 3_000], 42_000), { expected: 42_000, diff: 0 });
  assert.equal(cashDiff(50_000, [5_000], 40_000).diff, -5_000);
});

import { paidDays } from "./payroll";
test("someone who started inside the quincena is paid only the days from their first day", () => {
  const dates = quincenaDates(2026, 12, 1);
  assert.equal(paidDays(dates), 15);
  assert.equal(paidDays(dates, "2026-12-01"), 15);
  assert.equal(paidDays(dates, "2026-12-10"), 6);
  assert.equal(paidDays(quincenaDates(2026, 12, 2), "2026-12-17"), 15);
  assert.equal(quincenaPay(600_000, dates, [], 0, 0, "2026-12-10").base, 120_000);
});

test("salary defaults to the shift base unless the person has their own", () => {
  assert.equal(effectiveSalary(0, "MORNING"), 600_000);
  assert.equal(effectiveSalary(undefined, "FULL"), 1_400_000);
  assert.equal(effectiveSalary(650_000, "MORNING"), 650_000);
});

test("someone let go inside the quincena is paid up to and including their last day", () => {
  const dates = quincenaDates(2026, 12, 1);
  assert.equal(paidDays(dates, undefined, "2026-12-03"), 3);
  assert.equal(paidDays(dates, "2026-12-02", "2026-12-04"), 3);
  assert.equal(paidDays(dates, undefined, "2026-12-20"), 15);
});
