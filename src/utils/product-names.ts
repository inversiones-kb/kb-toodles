// Name clean-ups for adn_productos.PDT_DESCRIPCION, by confidence tier.
// A: whitespace only. B: a price code glued to the last word ("ROJOP2.5").
// C: every reference written as "REF-" (owner decision: REF, not RF).
// D: the trailing price code follows the real COP price (needs `price`).
export type NameTier = "A" | "B" | "C" | "D";

/** "P3" for 3.000 COP, "P3.3" for 3.300, "P700" for 700 (under 1.000 it is the price itself). */
export const priceCode = (price: number) =>
  "P" + (price >= 1000 ? String(Math.round(price / 100) / 10) : String(price));

const REF = /\bR(?:E)?F(?:\s*-\s*|\s+)(?=[A-Z0-9])/g;

export function fixName(name: string, tiers: NameTier[], price?: number): string {
  let out = name;
  if (tiers.includes("A")) out = out.replace(/\s+/g, " ").trim();
  // "ROJOP2.5" -> "ROJO P2.5": only a letter right before P and digits at the very end.
  if (tiers.includes("B")) out = out.replace(/([A-ZÑ])P(\d+(?:\.\d+)?)$/, "$1 P$2");
  if (tiers.includes("C")) out = out.replace(REF, "REF-");
  if (tiers.includes("D") && price && price > 0) out = out.replace(/ P\d+(?:\.\d+)?$/, " " + priceCode(price));
  return out;
}

/**
 * The name of a product whose price changed, with its price code matching. The code is replaced where it is: at the end, or (last one) in the middle of
 * the name; a name without any gets " P<code>" at the end. `how` tells which, so the card can warn when it was not the usual place.
 */
export function setPriceCode(name: string, price: number): { name: string; how: "end" | "middle" | "added" } {
  const code = priceCode(price);
  if (/ P\d+(?:\.\d+)?$/.test(name)) return { name: name.replace(/ P\d+(?:\.\d+)?$/, " " + code), how: "end" };
  const all = [...name.matchAll(/ P\d+(?:\.\d+)?(?=[\s(]|$)/g)];
  const last = all[all.length - 1];
  if (last?.index !== undefined) return { name: name.slice(0, last.index) + " " + code + name.slice(last.index + last[0].length), how: "middle" };
  return { name: `${name.trim()} ${code}`, how: "added" };
}

/** A name without its price code: she writes this part, the app puts the code at the end. */
export const bareName = (name: string) => name.toUpperCase().replace(/ P\d+(?:\.\d+)?(?=[\s(]|$)/g, "").replace(/\s+/g, " ").trim();
