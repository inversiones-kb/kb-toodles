import type { Line } from "../lib/payroll-period";
import { SHIFT_MAP, type Shift } from "../types/employee.types";
import { dayLabel } from "./payroll";

// The explanation of a quincena's net, as rows: one source for the detail window and for the text the admin copies to give to the person.
export type PayRow = { label: string; sub?: string; amount: number };

export const copMoney = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dd = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

/** Base first, then each thing that adds or takes away, each with the days or notes it comes from. They always add up to `l.net`. */
export function payRows(l: Line): PayRow[] {
  const days = l.dayValue ? Math.round(l.base / l.dayValue) : 0;
  const rows: PayRow[] = [];
  const range = [l.joined && l.start ? `desde el ${dd(l.start)}` : "", l.left && l.end ? `hasta el ${dd(l.end)}` : ""].filter(Boolean).join(" ");
  rows.push({ label: `Base: ${plural(days, "día", "días")} de la quincena`, sub: `Sueldo ${copMoney(l.salary)} ÷ 30 = ${copMoney(l.dayValue)} por día${range ? " · " + range : ""}`, amount: l.base });

  const unpaid = l.absences.filter((a) => !(a.justified && a.paid));
  if (unpaid.length) rows.push({ label: plural(unpaid.length, "falta", "faltas"), sub: unpaid.map((a) => dayLabel(a.date) + (a.note ? ": " + a.note : "")).join(" · "), amount: -unpaid.length * l.dayValue });
  const paidAbs = l.absences.filter((a) => a.justified && a.paid);
  if (paidAbs.length) rows.push({ label: plural(paidAbs.length, "falta justificada pagada", "faltas justificadas pagadas"), sub: paidAbs.map((a) => dayLabel(a.date)).join(" · "), amount: 0 });
  const partialAdjust = (l.partials ?? []).reduce((t, x) => t + x.value - l.dayValue, 0);
  if (partialAdjust !== 0) rows.push({ label: plural((l.partials ?? []).length, "día de otro turno", "días de otro turno"), sub: (l.partials ?? []).map((x) => `${dayLabel(x.date)} (${SHIFT_MAP[x.shift as Shift]?.title?.toLowerCase()})`).join(" · "), amount: partialAdjust });
  if (l.extras.length) rows.push({ label: plural(l.extras.length, "descanso trabajado", "descansos trabajados"), sub: l.extras.map((d) => dayLabel(d)).join(" · "), amount: l.extras.length * l.dayValue });
  for (const type of ["BONUS", "DEDUCTION"] as const)
    for (const e of l.events.filter((x) => x.type === type)) rows.push({ label: type === "BONUS" ? "Bono" : "Descuento", sub: dd(e.date) + (e.note ? ": " + e.note : ""), amount: type === "BONUS" ? e.amount : -e.amount });
  // A day is a third of a thousand pesos' worth of cents: the day value shown is rounded, so the rows can be a peso or two off the net.
  const off = l.net - rows.reduce((t, r) => t + r.amount, 0);
  if (off) rows.push({ label: "Ajuste por redondeo", amount: off });
  return rows;
}

/** The same explanation as text, ready to paste in a message. */
export function payText(l: Line, from: string, to: string): string {
  const sign = (n: number) => (n < 0 ? "−" : "+") + copMoney(Math.abs(n));
  const [base, ...rest] = payRows(l);
  return [
    `${l.name} · quincena del ${dd(from)} al ${dd(to)}`,
    `${base.label}: ${copMoney(base.amount)}`,
    base.sub,
    ...rest.map((r) => `${r.label}${r.sub ? ` (${r.sub})` : ""}: ${sign(r.amount)}`),
    `Neto de la quincena: ${copMoney(l.net)}`,
    ...(l.left ? ["Ya se le pagó al salir: este detalle es solo informativo."] : []),
  ].filter(Boolean).join("\n");
}
