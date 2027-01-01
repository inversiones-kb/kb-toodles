import type { Line } from "../lib/payroll-period";
import { SHIFT_MAP, type Shift } from "../types/employee.types";
import { dayLabel, to12h } from "./payroll";

// The explanation of a quincena's net, as rows: one source for the detail window and for the text the admin copies to give to the person.
export type PayRow = { label: string; sub?: string; amount: number };

/** Cash is handed out in whole thousands (owner decision 2026-12-31): the nearest 1.000 of the exact net. Old closed copies have no `pay`, so they pay their net. */
export const roundPay = (net: number) => Math.round(net / 1000) * 1000 || 0; // || 0: never "-0"
export const toPay = (l: Pick<Line, "net" | "pay">) => l.pay ?? l.net;
export const copMoney = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "17, 18, 19 y 20 dic" (same month) */
export const daysList = (dates: string[]) => {
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  if (months.length > 1) return dates.map((d) => dayLabel(d)).join(" · ");
  const nums = dates.map((d) => String(Number(d.slice(8))));
  const mon = dayLabel(dates[0]).split(" ").pop();
  return (nums.length > 1 ? nums.slice(0, -1).join(", ") + " y " + nums[nums.length - 1] : nums[0]) + " " + mon;
};
const dd = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

/** Base first, then each thing that adds or takes away, each with the days or notes it comes from. They always add up to `l.net`. */
export function payRows(l: Line, opts: { absenceNotes?: boolean; brief?: boolean; grouped?: boolean } = {}): PayRow[] {
  const withNotes = opts.absenceNotes !== false;
  const days = l.dayValue ? Math.round(l.base / l.dayValue) : 0;
  const rows: PayRow[] = [];
  const range = [l.joined && l.start ? `desde el ${dd(l.start)}` : "", l.left && l.end ? `hasta el ${dd(l.end)}` : ""].filter(Boolean).join(" ");
  rows.push({ label: `Base: ${plural(days, "día", "días")} de la quincena`, sub: opts.brief ? undefined : `Sueldo ${copMoney(l.salary)} ÷ 30 = ${copMoney(l.dayValue)} por día${range ? " · " + range : ""}`, amount: l.base });

  const unpaid = l.absences.filter((a) => !(a.justified && a.paid));
  if (unpaid.length && !opts.brief && !opts.grouped) for (const a of unpaid) rows.push({ label: "Falta · " + dayLabel(a.date), sub: a.note, amount: -l.dayValue });
  else if (unpaid.length) rows.push({ label: plural(unpaid.length, "falta", "faltas"), sub: unpaid.map((a) => (opts.brief ? dd(a.date) : dayLabel(a.date)) + (withNotes && a.note ? ": " + a.note : "")).join(" · "), amount: -unpaid.length * l.dayValue });
  const paidAbs = l.absences.filter((a) => a.justified && a.paid);
  if (paidAbs.length) rows.push({ label: plural(paidAbs.length, "falta justificada pagada", "faltas justificadas pagadas"), sub: paidAbs.map((a) => dayLabel(a.date)).join(" · "), amount: 0 });
  for (const c of l.credited ?? []) rows.push({ label: "Día completo reconocido", sub: `${opts.brief ? dd(c.date) : dayLabel(c.date)}${c.leave ? " · salió " + to12h(c.leave) : ""}${c.note ? " (" + c.note + ")" : ""}: se te pagó el turno completo aunque no lo terminaste`, amount: 0 });
  const partials = l.partials ?? [];
  // Days paid less than their usual: say when they left and why, or nobody can tell where the discount comes from.
  const lessDays = partials.filter((x) => x.value < l.dayValue).map((x) => `${dd(x.date)}${x.leave ? " salió " + to12h(x.leave) : ""}${x.note ? ": " + x.note : ""}`);
  const partialAdjust = partials.reduce((t, x) => t + x.value - l.dayValue, 0);
  let partialRow: PayRow | null = null;
  if (partialAdjust !== 0 && !opts.brief && !opts.grouped) {
    for (const x of partials) rows.push({ label: `${SHIFT_MAP[x.shift as Shift]?.title ?? x.shift} · ${dayLabel(x.date)}`, sub: `${x.value < l.dayValue ? "Menos" : "Más"} que su turno${x.leave && x.value < l.dayValue ? " · salió " + to12h(x.leave) : ""}${x.note && x.value < l.dayValue ? ": " + x.note : ""}`, amount: x.value - l.dayValue });
    partialRow = rows[rows.length - 1];
  } else if (partialAdjust !== 0) {
    const shifts = [...new Set(partials.map((x) => x.shift))];
    const one = shifts.length === 1 ? SHIFT_MAP[shifts[0] as Shift]?.title?.toLowerCase() : null;
    partialRow = {
      label: one ? `${plural(partials.length, "día", "días")} en turno ${one}` : plural(partials.length, "día de otro turno", "días de otro turno"),
      sub: opts.brief ? `${copMoney(Math.abs(Math.round(partialAdjust / partials.length)))} ${partialAdjust < 0 ? "menos" : "más"} por día${lessDays.length ? " · " + lessDays.join(" · ") : ""}` : one ? `${daysList(partials.map((x) => x.date))} · diferencia de {EACH} por día frente a su turno (${SHIFT_MAP[l.shift as Shift]?.title?.toLowerCase() ?? l.shift})${lessDays.length ? " · " + lessDays.join(" · ") : ""}` : partials.map((x) => `${dayLabel(x.date)} (${SHIFT_MAP[x.shift as Shift]?.title?.toLowerCase()})`).join(" · "),
      amount: partialAdjust,
    };
    rows.push(partialRow);
  }
  if (l.extras.length) rows.push({ label: plural(l.extras.length, "descanso trabajado", "descansos trabajados"), sub: l.extras.map((d) => dayLabel(d)).join(" · "), amount: l.extras.length * l.dayValue });
  for (const type of ["BONUS", "DEDUCTION"] as const)
    for (const e of l.events.filter((x) => x.type === type)) rows.push({ label: type === "BONUS" ? "Bono" : "Descuento", sub: dd(e.date) + (e.note ? ": " + e.note : ""), amount: type === "BONUS" ? e.amount : -e.amount });
  for (const e of l.events.filter((x) => x.type === "ADVANCE")) rows.push({ label: "Adelanto ya entregado", sub: dd(e.date) + (e.note ? ": " + e.note : ""), amount: -e.amount });
  // A day is a third of a thousand pesos' worth of cents: the day value shown is rounded, so the rows can be a peso or two off the net.
  const off = l.net - rows.reduce((t, r) => t + r.amount, 0);
  if (off && partialRow && Math.abs(off) < 20) partialRow.amount += off; // the per-day values are rounded: the pesos belong to that row, not to a line of their own
  else if (off) rows.push({ label: "Ajuste por redondeo", amount: off });
  if (partialRow?.sub) partialRow.sub = partialRow.sub.replace("{EACH}", copMoney(Math.abs(Math.round(partialRow.amount / partials.length))));
  return rows;
}

/** The same explanation as text, ready to paste in a message. */
export function payText(l: Line, from: string, to: string): string {
  const sign = (n: number) => (n < 0 ? "−" : "+") + copMoney(Math.abs(n));
  const [base, ...rest] = payRows(l, { grouped: true });
  return [
    `${l.name} · quincena del ${dd(from)} al ${dd(to)}`,
    `${base.label}: ${copMoney(base.amount)}`,
    base.sub,
    ...rest.map((r) => `${r.label}${r.sub ? ` (${r.sub})` : ""}: ${sign(r.amount)}`),
    ...(toPay(l) !== l.net ? [`Neto calculado: ${copMoney(l.net)}`, `Redondeo para pagar en efectivo: ${sign(toPay(l) - l.net)}`, `Total a pagar: ${copMoney(toPay(l))}`] : [`Neto de la quincena: ${copMoney(l.net)}`]),
    ...l.events.filter((e) => e.type === "INCIDENT").map((e) => `Llamado de atención (${dd(e.date)}): ${e.note}`),
    ...(l.left ? ["Ya se le pagó al salir: este detalle es solo informativo."] : []),
  ].filter(Boolean).join("\n");
}
