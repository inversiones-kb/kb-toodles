// Dates that move sales and END: what is ordered for them has to arrive before, and not be left over.
// The quantities already follow last year's sales; this only warns. Add dates here.

const DAY = 864e5;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Venezuela's Children's Day: third Sunday of July. */
export function childrensDay(year: number): string {
  const first = new Date(Date.UTC(year, 6, 1));
  return iso(new Date(Date.UTC(year, 6, 1 + ((7 - first.getUTCDay()) % 7) + 14)));
}

const EVENTS = [
  { name: "Navidad", date: (y: number) => `${y}-12-24`, groups: ["Juguetería"], leadDays: 54 },
  { name: "el Día del Niño", date: childrensDay, groups: ["Juguetería"], leadDays: 45 },
];

// Groups bought once a year, ahead of time: [first, last] month-day in which they are worth suggesting.
// Christmas goods are ordered about a month before December; later, homes are already decorated.
const ORDER_SEASON: Record<string, [string, string]> = { Navidad: ["09-01", "10-31"] };

/** False when the group's yearly purchase is not due (already made, or too early). */
export function inOrderingSeason(group: string, today: string): boolean {
  const season = ORDER_SEASON[group];
  const day = today.slice(5);
  return !season || (day >= season[0] && day <= season[1]);
}

/** The warning for a product group if one of its dates is coming soon (`today` as YYYY-MM-DD), else null. */
export function upcomingEvent(group: string, today: string): string | null {
  const year = Number(today.slice(0, 4));
  for (const e of EVENTS) {
    if (!e.groups.includes(group)) continue;
    const days = Math.round((Date.parse(e.date(year)) - Date.parse(today)) / DAY);
    if (days >= 0 && days <= e.leadDays) {
      return `Faltan ${days} días para ${e.name}: pide solo lo que llegue y se venda a tiempo.`;
    }
  }
  return null;
}
