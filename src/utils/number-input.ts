// Number boxes that group thousands with "." while you type (es-CO): "25000" shows "25.000", decimals use ",". A "." typed by hand is taken as the
// decimal mark (people type 4.17); the dots the box itself writes are only grouping.

const group = (int: string) => int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export const formatNumber = (n: number | null | undefined): string => {
  if (n == null || !Number.isFinite(n)) return "";
  const [int, dec] = String(Math.round(n * 1e4) / 1e4).split(".");
  const neg = int.startsWith("-");
  return (neg ? "-" : "") + group(neg ? int.slice(1) : int) + (dec ? "," + dec : "");
};

/** What the box should show for `raw` just after a keystroke; `dotAt` is the index of a "." the person just typed (taken as the decimal mark). */
export function liveFormat(raw: string, dotAt: number | null = null): { text: string; sig: (caret: number) => number } {
  const s = dotAt != null && raw[dotAt] === "." ? raw.slice(0, dotAt) + "," + raw.slice(dotAt + 1) : raw;
  const sig = (caret: number) => [...s.slice(0, caret)].filter((c) => /[\d,]/.test(c)).length;
  const comma = s.indexOf(",");
  const int = (comma < 0 ? s : s.slice(0, comma)).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const dec = comma < 0 ? null : s.slice(comma + 1).replace(/\D/g, "").slice(0, 4);
  return { text: group(int) + (dec !== null ? "," + dec : ""), sig };
}

/** Where the caret goes after reformatting: after the same count of digits/commas it had before. */
export function caretAfter(text: string, significant: number): number {
  if (significant <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) if (/[\d,]/.test(text[i]) && ++seen === significant) return i + 1;
  return text.length;
}

/** The number in a box ("25.000" -> 25000, "4,17" -> 4.17); empty or not a number -> null. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return t === "" || !Number.isFinite(n) ? null : n;
}
