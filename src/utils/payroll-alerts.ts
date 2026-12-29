import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES } from "../types/businessBranch.types";
import { dayLabel, lateAlert, cashOff, cashDiffWords } from "./payroll";
import type { TodayItem } from "./today";

// What the "Hoy" board says about people: only what the admin has to act on.
export const ALERT_DAYS = 7;
/** Late this many times in LATE_WINDOW_DAYS is a pattern, not a bad morning. */
export const LATE_REPEATS = 3;
export const LATE_WINDOW_DAYS = 15;

export type AlertDay = { employee_id: string; name: string; branch: string; date: string; status: string; justified?: boolean; late_min?: number; shift?: string; worked_shift?: string | null; cash_diff?: number; cash_parts?: number[]; cash_reviewed?: boolean; leave?: string | null };
export type AlertEvent = { employee_id: string; name: string; branch: string; date: string; type: string; note?: string; reviewed_at?: string };

const daysAgo = (today: string, n: number) => new Date(Date.parse(today + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const plain = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);
const cop = (n: number) => (n < 0 ? "−" : "+") + "$" + new Intl.NumberFormat("es-VE").format(Math.abs(n));
const first = (name: string) => name.split(" ")[0];

export function payrollAlerts(days: AlertDay[], events: AlertEvent[], today: string): TodayItem[] {
  const items: TodayItem[] = [];
  const recent = daysAgo(today, ALERT_DAYS);
  const lateFrom = daysAgo(today, LATE_WINDOW_DAYS);

  for (const b of BUSINESS_BRANCHES) {
    const title = BUSINESS_BRANCH_MAP[b].title;
    const mine = days.filter((d) => d.branch === b);
    // The admin works the quincena: the link opens that person's day there.
    const href = (d: { employee_id: string; date: string }) => `/${b}/dashboard/nomina/quincena?open=${d.employee_id}_${d.date}`;

    const absent = mine.filter((d) => d.status === "ABSENT" && !d.justified && d.date >= recent && d.date <= today);
    if (absent.length)
      items.push({
        id: `absent:${b}`,
        area: "nomina",
        tone: "danger",
        title: `${title}: ${plural(absent.length, "falta sin justificar", "faltas sin justificar")}`,
        detail: absent.map((d) => `${first(d.name)} (${dayLabel(d.date)})`).join(" · "),
        href: href(absent.sort((x, y) => y.date.localeCompare(x.date))[0]),
      });

    // A past day where someone came and nobody settled their exit: the money was never counted and the shift end is unknown (usually the store administrator forgot it).
    const open = mine.filter((d) => (d.status === "PRESENT" || d.status === "WORKED_REST") && !d.leave && d.date < today);
    if (open.length)
      items.push({
        id: `noexit:${b}`,
        area: "nomina",
        tone: "danger",
        title: `${title}: ${plural(open.length, "día sin salida registrada", "días sin salida registrada")}`,
        detail: open.map((d) => `${first(d.name)} (${dayLabel(d.date)})`).join(" · "),
        href: href(open.sort((x, y) => x.date.localeCompare(y.date))[0]),
      });

    const off = mine.filter((d) => cashOff(d) && !d.cash_reviewed && d.date >= recent);
    if (off.length)
      items.push({
        id: `cash:${b}`,
        area: "nomina",
        tone: "danger",
        title: `${title}: ${plural(off.length, "empleado con el dinero sin cuadrar", "empleados con el dinero sin cuadrar")}`,
        detail: off.map((d) => `${first(d.name)} ${(d.cash_parts?.length ?? 0) > 1 ? cashDiffWords(d, plain) : cop(d.cash_diff!)}`).join(" · "),
        href: href(off.sort((x, y) => y.date.localeCompare(x.date))[0]),
      });

    const lateBy = new Map<string, { name: string; n: number; last: string }>();
    for (const d of mine) {
      if (!lateAlert(d) || d.date < lateFrom || d.date > today) continue;
      const row = lateBy.get(d.employee_id) ?? { name: d.name, n: 0, last: d.date };
      row.n++;
      row.last = d.date > row.last ? d.date : row.last;
      lateBy.set(d.employee_id, row);
    }
    const repeaters = [...lateBy.values()].filter((r) => r.n >= LATE_REPEATS);
    if (repeaters.length)
      items.push({
        id: `late:${b}`,
        area: "nomina",
        tone: "warning",
        title: `${title}: ${plural(repeaters.length, "empleado llega tarde seguido", "empleados llegan tarde seguido")}`,
        detail: repeaters.map((r) => `${first(r.name)}: ${r.n} veces en ${LATE_WINDOW_DAYS} días`).join(" · "),
        href: `/${b}/dashboard/nomina/quincena`,
      });

    // The store administrator's bonus suggestions the app admin has not decided yet (a quincena is ~15 days, so the whole window counts).
    const bonuses = events.filter((e) => e.branch === b && e.type === "BONUS_SUGGESTION" && !e.reviewed_at && e.date <= today);
    if (bonuses.length)
      items.push({
        id: `bonus:${b}`,
        area: "nomina",
        tone: "default",
        title: `${title}: ${plural(bonuses.length, "sugerencia de bono sin revisar", "sugerencias de bono sin revisar")}`,
        detail: bonuses.map((e) => `${first(e.name)}${e.note ? `: ${e.note}` : ""}`).join(" · "),
        href: `/${b}/dashboard/nomina/quincena`,
      });

    const incidents = events.filter((e) => e.branch === b && e.type === "INCIDENT" && e.date >= recent);
    if (incidents.length)
      items.push({
        id: `incident:${b}`,
        area: "nomina",
        tone: "warning",
        title: `${title}: ${plural(incidents.length, "incidente anotado", "incidentes anotados")}`,
        detail: incidents.map((e) => `${first(e.name)}${e.note ? `: ${e.note}` : ""}`).join(" · "),
        href: `/${b}/dashboard/nomina/quincena`,
      });
  }
  return items;
}
