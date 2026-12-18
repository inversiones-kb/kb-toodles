import { BUSINESS_BRANCHES, type BusinessBranch } from "../types/businessBranch.types";
import type { OrderLine } from "../validations/purchase-order.validations";
import { arrivedQty } from "./orders.utils";
import { pairKey } from "./assistant";
import { isDecided, linkedTo, type LinkIndex } from "./link-index";
import { setPriceCode } from "./product-names";

// A price change in ADN: its three price columns plus the "P" price code at the end of the name.

export type PriceValues = { cop: number; p: number; usd: number; name: string };
/** ADN's own rates (table `tasa`): PRE_PRECIO = COP x cop, PRE_PRECIOUSD = PRE_PRECIO / usd. */
export type Factors = { cop: number; usd: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
export const samePrices = (a: PriceValues, b: PriceValues) => same(a.cop, b.cop) && same(a.p, b.p) && same(a.usd, b.usd);

/** What to write for `price` (COP), or why it can't be done. */
/** `nameNote` is set when the price code was not at the end of the name: the card says so. */
export function planPrice(now: PriceValues, factors: Factors, price: number): { after: PriceValues; nameNote?: string } | { problem: string } {
  if (!(price > 0) || price % 100 !== 0 || price > 10_000_000) return { problem: "El precio debe ser en pesos y en cientos, p. ej. 3.500." };
  if (same(now.cop, price)) return { problem: "Ya tiene ese precio." };
  // A row that doesn't follow ADN's formula has something else wrong: not ours to overwrite.
  if (Math.abs(now.p - round2(now.cop * factors.cop)) > 0.01) return { problem: "Su precio está raro en ADN: corrígelo allá primero." };
  const { name, how } = setPriceCode(now.name, price);
  if (name.length > 80) return { problem: "El nombre quedaría demasiado largo." };
  const p = round2(price * factors.cop);
  const nameNote = how === "added" ? "El nombre no tenía código P: lo agregué al final. Revísalo." : how === "middle" ? "La P estaba en medio del nombre: la cambié ahí. Revísalo." : undefined;
  return { after: { cop: price, p, usd: round2(p / factors.usd), name }, ...(nameNote ? { nameNote } : {}) };
}

type Match = { branch: BusinessBranch; code: string; name: string };

/**
 * What she named, found in both stores, as distinct products. A store's code means something else in the
 * other one, so two matches are one product only through a confirmed link, or (undecided) the same name.
 */
export function distinctProducts<T extends Match>(matches: T[], links: LinkIndex): T[][] {
  const groups: T[][] = [];
  for (const m of matches) {
    const group = groups.find(
      (g) =>
        g.length === 1 &&
        g[0].branch !== m.branch &&
        (linkedTo(links, g[0].branch, g[0].code, m.branch) === m.code ||
          (!isDecided(links, g[0].branch, g[0].code) && !isDecided(links, m.branch, m.code) && pairKey(g[0].name) === pairKey(m.name))),
    );
    if (group) group.push(m);
    else groups.push([m]);
  }
  return groups;
}

/**
 * The sale prices a received order asks for: one entry per store product that arrived and has a price on its
 * line. Lines without a price, or without a code or arrivals, are not touched and are counted so she knows.
 */
export function pricesFromOrder(lines: OrderLine[]) {
  const wanted: { branch: BusinessBranch; code: string; name: string; price: number }[] = [];
  let withoutPrice = 0;
  for (const l of lines) {
    for (const b of BUSINESS_BRANCHES) {
      const link = l.links[b];
      if (!link || !(l.qty[b] ?? 0) || arrivedQty(l, b) <= 0) continue;
      if (l.price && l.price > 0) wanted.push({ branch: b, code: link.code, name: link.name, price: l.price });
      else withoutPrice++;
    }
  }
  return { wanted, withoutPrice };
}
