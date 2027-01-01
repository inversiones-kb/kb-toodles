import assert from "node:assert/strict";
import { test } from "node:test";
import { cashDay, cashDiffWords, cashOff, dayValue, effectiveSalary, isLate, mayLunch, minutesLate, quincenaDates, quincenaPay, shiftWhileHere } from "./payroll";

test("day value is the monthly salary over 30", () => assert.equal(dayValue(600_000), 20_000));

test("lateness counts from 7:35 (morning) or the shift start, with 15 minutes of tolerance in the morning (alert after 7:50)", () => {
  assert.equal(minutesLate("MORNING", "07:50"), 15);
  assert.equal(minutesLate("MORNING", "07:33"), 0);
  assert.equal(minutesLate("AFTERNOON", "13:40"), 0);
  assert.equal(isLate("MORNING", "07:50"), false);
  assert.equal(isLate("MORNING", "07:51"), true);
  assert.equal(isLate("AFTERNOON", "14:20"), false);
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

import { paidDays, otherShiftDayValue } from "./payroll";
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

test("a day worked in another shift pays the base of that shift over 30, and days not worked take their day off", () => {
  const dates = quincenaDates(2026, 12, 1);
  const marks = [
    { date: "2026-12-01", status: "PRESENT" as const },
    { date: "2026-12-02", status: "PRESENT" as const, shift: "MORNING" as const },
    { date: "2026-12-03", status: "ABSENT" as const },
  ];
  const pay = quincenaPay(1_400_000, dates, marks, 0, 0, undefined, undefined, "FULL");
  assert.equal(pay.partialDays, 1);
  assert.equal(pay.partialAdjust, -26_667);
  assert.equal(pay.net, 626_667); // 700.000 base - a day not worked - the half-day difference
  // The usual shift is never an adjustment, and without a usual shift nothing changes.
  assert.equal(quincenaPay(1_400_000, dates, [{ date: "2026-12-02", status: "PRESENT", shift: "FULL" }], 0, 0, undefined, undefined, "FULL").partialDays, 0);
  assert.equal(quincenaPay(1_400_000, dates, [{ date: "2026-12-02", status: "PRESENT", shift: "MORNING" }]).partialDays, 0);
  // Without an own salary for that shift, the base of the shift is used.
  assert.equal(otherShiftDayValue("AFTERNOON"), 700_000 / 30);
  // With their own salary for that shift (Yomary: 1.500.000 full, 700.000 when only mornings) that one is used, not the base 600.000.
  assert.equal(otherShiftDayValue("MORNING", { MORNING: 700_000 }), 700_000 / 30);
  assert.equal(otherShiftDayValue("MORNING", { MORNING: 0 }), 600_000 / 30);
  const own = quincenaPay(1_500_000, dates, [{ date: "2026-12-02", status: "PRESENT", shift: "MORNING" }], 0, 0, undefined, undefined, "FULL", { MORNING: 700_000 });
  assert.equal(own.partialAdjust, Math.round(700_000 / 30 - 1_500_000 / 30));
});

import { lateRefShift, minutesEarly, shiftOnArrival, arrivalAnomaly, shiftOnExit } from "./payroll";
test("changing the shift of the day never forgives lateness unless the app admin does it", () => {
  // A morning person arriving at 12:40 and labelled afternoon by the store administrator: still measured from 7:20.
  assert.equal(lateRefShift("MORNING", "AFTERNOON", false), "MORNING");
  assert.equal(minutesLate(lateRefShift("MORNING", "AFTERNOON", false), "12:40"), 305);
  // The app admin decides: afternoon counts.
  assert.equal(lateRefShift("MORNING", "AFTERNOON", true), "AFTERNOON");
  // A full person doing only the morning (same start) or an afternoon person arriving for a full day (earlier start): the worked shift counts.
  assert.equal(lateRefShift("FULL", "MORNING", false), "MORNING");
  assert.equal(lateRefShift("AFTERNOON", "FULL", false), "FULL");
  // No worked shift: their own.
  assert.equal(lateRefShift("FULL", null, false), "FULL");
});

test("someone let go inside the quincena is paid up to and including their last day", () => {
  const dates = quincenaDates(2026, 12, 1);
  assert.equal(paidDays(dates, undefined, "2026-12-03"), 3);
  assert.equal(paidDays(dates, "2026-12-02", "2026-12-04"), 3);
  assert.equal(paidDays(dates, undefined, "2026-12-20"), 15);
});

test("the system recognizes the shift from the hours, and says what is odd", () => {
  assert.equal(minutesEarly("MORNING", "13:00"), 60);
  assert.equal(minutesEarly("FULL", "21:05"), 0);
  assert.equal(shiftOnArrival("FULL", "13:55").shift, "AFTERNOON"); // a full-time person who only does the afternoon
  assert.equal(shiftOnArrival("MORNING", "13:00").shift, "MORNING"); // very late, never re-labelled
  assert.equal(shiftOnArrival("FULL", "22:00").outside, true);
  assert.equal(arrivalAnomaly("FULL", "07:30").kind, null);
  assert.equal(arrivalAnomaly("MORNING", "10:00").kind, "late");
  assert.equal(arrivalAnomaly("MORNING", "10:00").late, 145);
  assert.equal(arrivalAnomaly("FULL", "13:55").kind, "shift");
  assert.equal(arrivalAnomaly("MORNING", "22:00").kind, "outside");
  assert.equal(arrivalAnomaly("AFTERNOON", "14:00").kind, null);
  assert.equal(shiftOnExit("MORNING", "07:30", "15:00"), "MORNING"); // an hour extra is not a full day
  assert.equal(shiftOnExit("MORNING", "07:30", "16:00"), "MORNING");
  assert.equal(shiftOnExit("MORNING", "07:30", "18:00"), "FULL");
  assert.equal(shiftOnExit("FULL", "07:30", "15:00"), "MORNING");
  assert.equal(shiftOnExit("FULL", "07:30", "21:00"), "FULL");
  assert.equal(shiftOnExit("FULL", "13:55", "21:00"), "AFTERNOON");
  assert.equal(shiftOnExit("MORNING", "13:00", "21:00"), "MORNING");
  assert.equal(shiftOnExit("FULL", "22:00", "23:00"), "FULL");
});

import { hasData } from "./payroll";
test("the payroll has data only from the second quincena of December 2026", () => {
  assert.equal(hasData(2026, 12, 1), false);
  assert.equal(hasData(2026, 11, 2), false);
  assert.equal(hasData(2026, 12, 2), true);
  assert.equal(hasData(2027, 1, 1), true);
});

import { dayLabel } from "./payroll";
test("days read as weekday, number and month", () => {
  assert.equal(dayLabel("2026-12-16"), "mié 16 dic");
  assert.equal(dayLabel("2026-12-31", true), "jue 31 dic 2026");
});

test("cashDay: income adds, expenses subtract, the exit is measured against the sum", () => {
  const a = { cash_in: 50000, expenses: [{ amount: 4000, at: "2026-12-17T13:00:00Z" }], income: [{ amount: 20000, at: "2026-12-17T14:00:00Z" }] };
  assert.deepEqual(cashDay(a), { expected: 66000, diff: null, parts: [] });
  assert.deepEqual(cashDay({ ...a, cash_out: 66000 }), { expected: 66000, diff: 0, parts: [0] });
  assert.equal(cashDay({ ...a, cash_out: 60000 }).diff, -6000);
});

test("cashDay: lunch count settles the morning and the afternoon may start from another amount", () => {
  const base = { cash_in: 50000, expenses: [{ amount: 4000, at: "2026-12-17T13:35:00Z" }] };
  const lunch = { out_at: "2026-12-17T18:00:00Z", out_cash: 46000, back_at: "2026-12-17T19:11:00Z" };
  // counted right at lunch, nothing else: the morning is fine and the afternoon continues from what they left with
  assert.deepEqual(cashDay({ ...base, breaks: [lunch] }), { expected: 46000, diff: 0, parts: [0] });
  // they left money at home and return with 80.000: the afternoon starts from there, the morning stays settled
  const back = { ...lunch, back_cash: 80000 };
  assert.deepEqual(cashDay({ ...base, breaks: [back] }), { expected: 80000, diff: 0, parts: [0] });
  // afternoon expense and income count only after the return; the exit measures the afternoon alone
  const pm = { ...base, breaks: [back], expenses: [...base.expenses, { amount: 10000, at: "2026-12-17T20:00:00Z" }], income: [{ amount: 5000, at: "2026-12-17T21:00:00Z" }], cash_out: 75000 };
  assert.deepEqual(cashDay(pm), { expected: 75000, diff: 0, parts: [0, 0] });
  // a morning shortage found at lunch is kept even when the afternoon is right
  assert.equal(cashDay({ ...base, breaks: [{ ...lunch, out_cash: 40000 }], cash_out: 40000 }).diff, -6000);
  // nothing counted at lunch: the day flows on as one
  assert.deepEqual(cashDay({ ...base, breaks: [{ out_at: lunch.out_at, back_at: lunch.back_at }], cash_out: 46000 }), { expected: 46000, diff: 0, parts: [0] });
});

test("cashDay: each counted part is its own account, a shortage never hides behind a surplus", () => {
  const base = { cash_in: 50000, expenses: [{ amount: 4000, at: "2026-12-17T13:35:00Z" }] };
  const lunch = { out_at: "2026-12-17T18:00:00Z", out_cash: 40000, back_at: "2026-12-17T19:11:00Z", back_cash: 40000 };
  const r = cashDay({ ...base, breaks: [lunch], cash_out: 46000 });
  assert.deepEqual(r.parts, [-6000, 6000]);
  assert.equal(r.diff, 0);
  assert.equal(cashOff({ cash_diff: r.diff, cash_parts: r.parts }), true);
  assert.equal(cashOff({ cash_diff: 0, cash_parts: [0, 0] }), false);
  const fmt = (n: number) => "$" + n;
  assert.equal(cashDiffWords({ cash_diff: 0, cash_parts: r.parts }, fmt), "Mañana: faltan $6000 · Tarde: sobran $6000");
  assert.equal(cashDiffWords({ cash_diff: -6000, cash_parts: [-6000] }, fmt), "le faltan $6000");
  assert.equal(cashDiffWords({ cash_diff: 0 }, fmt), "cuadra");
});

test("a morning person can go to lunch; the exit hours still decide their day and its pay", () => {
  assert.equal(mayLunch("MORNING"), true);
  assert.equal(mayLunch("FULL"), true);
  assert.equal(mayLunch("AFTERNOON"), false);
  // an afternoon person who came in the morning to work the full day may go to lunch; one arriving at their hour may not
  assert.equal(mayLunch("AFTERNOON", "07:20"), true);
  assert.equal(mayLunch("AFTERNOON", "13:50"), false);
  // usual MORNING, arrives 7:20: leaves 14:00 = morning day, leaves 21:00 = full day
  assert.equal(shiftOnExit("MORNING", "07:20", "14:00"), "MORNING");
  assert.equal(shiftOnExit("MORNING", "07:20", "21:00"), "FULL");
  // quincena: 14 morning days at the morning day + 1 full day at her own full-shift salary / 30 (not the morning one)
  const dates = Array.from({ length: 15 }, (_, i) => `2026-12-${String(16 + (i % 15)).padStart(2, "0")}`);
  const marks = dates.map((date, i) => ({ date, status: "PRESENT" as const, ...(i === 0 ? { shift: "FULL" as const } : {}) }));
  const pay = quincenaPay(600_000, dates, marks, 0, 0, undefined, undefined, "MORNING", { FULL: 1_500_000 });
  assert.equal(pay.net, Math.round(14 * 20_000 + 1_500_000 / 30 + 0));
});

test("a day still running is judged by the arrival: morning people stay morning, anyone else in since the morning is full, afternoon arrivals are afternoon", () => {
  assert.equal(shiftWhileHere("MORNING", "07:30"), "MORNING"); // a missing exit never turns them into a full day
  assert.equal(shiftWhileHere("FULL", "07:43"), "FULL");
  assert.equal(shiftWhileHere("AFTERNOON", "07:50"), "FULL"); // Flor on 31 Dec
  assert.equal(shiftWhileHere("AFTERNOON", "13:50"), "AFTERNOON");
  assert.equal(shiftWhileHere("FULL", "13:50"), "AFTERNOON");
  assert.equal(shiftWhileHere("MORNING", "13:50"), "MORNING"); // never re-labelled
});
