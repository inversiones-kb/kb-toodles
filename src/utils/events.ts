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

// Departments bought once a year, ahead of time: [first, last] month-day in which they are worth suggesting.
// Christmas goods ("10") are ordered about a month before December; later, homes are already decorated.
// By department (first two digits of the code), never by a group's name (her families rename it) nor by a word in the
// product's name ("foami verde navidad" is a colour that sells all year).
const ORDER_SEASON: Record<string, [string, string]> = { "10": ["09-01", "10-31"] };

/** False when this product's yearly purchase is not due (already made, or too early). */
export function inOrderingSeason(code: string, today: string): boolean {
  const season = ORDER_SEASON[code.slice(0, 2)];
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
