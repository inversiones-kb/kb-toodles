// A time of day in the store's clock (Caracas), 12 hours with am / pm: "9:05 am", "2:17 pm".
export function timeAmPm(v: unknown): string {
  const d = (v as { toDate?: () => Date })?.toDate?.() ?? new Date(v as string);
  if (Number.isNaN(d.getTime())) return "--";
  const parts = new Intl.DateTimeFormat("es-VE", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  // the locale writes "a. m." / "p. m." (sometimes with a narrow no-break space): keep just am / pm
  return get("hour") + ":" + get("minute") + " " + get("dayPeriod").replace(/[.\s  ]/g, "").toLowerCase();
}
