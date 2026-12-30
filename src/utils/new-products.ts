import type { BusinessBranch } from "../types/businessBranch.types";

// A product that is not in ADN yet gets the next free code of its department (first two digits = department, last four =
// its own number), so when ADN loads it with that code the order line already matches.

/** Stores where a new product is created in ADN at once (the others only hold its code). */
export const CREATES_IN_ADN: BusinessBranch[] = ["la-fria", "colon"];

/** Next free code: one above the highest code of the department, counting the ones already reserved (a count + 1 could hit an existing code). */
export function nextCode(prefix: string, existing: string[], reserved: string[]): string | null {
  let max = 0;
  for (const c of [...existing, ...reserved]) if (/^\d{6}$/.test(c) && c.startsWith(prefix)) max = Math.max(max, Number(c.slice(2)));
  return max >= 9999 ? null : prefix + String(max + 1).padStart(4, "0");
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** The department she named, by its two digits or its name: exactly one, or the options to ask about. */
export function pickDepartment(said: string | undefined, departments: { prefix: string; name: string }[]): { prefix: string; name: string } | { options: string[] } {
  const want = plain(said ?? "");
  if (!want) return { options: departments.map((d) => `${d.prefix} ${d.name}`) };
  const byDigits = /^\d{1,2}$/.test(want) ? departments.find((d) => d.prefix === want.padStart(2, "0")) : undefined;
  if (byDigits) return byDigits;
  const hits = departments.filter((d) => plain(d.name).includes(want) || want.includes(plain(d.name)));
  return hits.length === 1 ? hits[0] : { options: (hits.length ? hits : departments).map((d) => `${d.prefix} ${d.name}`) };
}
