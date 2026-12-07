// Minimum stock rules: one number per PRODUCT, defined by department (first two digits of the
// code), by a group of products found by words in the name, or both. A group rule can also
// carry a price range (e.g. "Boxer from 10.000 COP"). Most specific rule wins:
// price range > longer phrase > earlier in the list. Products matching no rule have no minimum.
export type StockRule = {
  label: string;
  /** Department = first two digits of the product code, e.g. "01". */
  department: string;
  /** Whole words/phrases in the name; any one matching makes the rule apply. Omit = whole department. */
  words?: string[];
  /** COP price range, [gte, lt). */
  price_gte?: number;
  price_lt?: number;
  min: number;
};

export type RuleProduct = { code: string; name: string; price: number };

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
export const tokens = (name: string) => strip(name).split(/[^A-Z0-9]+/).filter(Boolean);
// "LAPICEROS" counts as "LAPICERO".
const same = (a: string, b: string) => a === b || a === b + "S" || a === b + "ES";

/** Length (in words) of the best phrase of `words` found in the name, 0 if none. */
function phraseHit(t: string[], words: string[]): number {
  let best = 0;
  for (const phrase of words) {
    const w = strip(phrase).split(" ");
    for (let i = 0; i + w.length <= t.length; i++) {
      if (w.every((x, j) => same(t[i + j], x))) best = Math.max(best, w.length);
    }
  }
  return best;
}

export type RuleMatch = { rule: StockRule; index: number; specificity: number };

/** Every rule that applies to the product, best first. */
export function matchingRules(p: RuleProduct, rules: StockRule[]): RuleMatch[] {
  const dep = p.code.slice(0, 2);
  const t = tokens(p.name);
  const out: RuleMatch[] = [];
  rules.forEach((rule, index) => {
    if (rule.department !== dep) return;
    if (rule.price_gte != null && !(p.price >= rule.price_gte)) return;
    if (rule.price_lt != null && !(p.price < rule.price_lt)) return;
    const hit = rule.words ? phraseHit(t, rule.words) : 0;
    if (rule.words && !hit) return;
    const priced = rule.price_gte != null || rule.price_lt != null ? 100 : 0;
    // Group rules (words) beat the whole-department rule.
    out.push({ rule, index, specificity: (rule.words ? 10 : 0) + hit + priced });
  });
  return out.sort((a, b) => b.specificity - a.specificity || a.index - b.index);
}

export function resolveMinimum(p: RuleProduct, rules: StockRule[]): { min: number; rule: StockRule } | null {
  const best = matchingRules(p, rules)[0];
  return best ? { min: best.rule.min, rule: best.rule } : null;
}

export type MinimumOverride = { exclude?: boolean; min?: number };
export type MinimumRow<T> = { product: T; min: number; rule: StockRule; ruleIndex: number; missing: number; override?: MinimumOverride };

type Stocked = RuleProduct & { stock: number; entry_date: string | null };

/**
 * Products below their minimum. A product is "active" when a reception note brought it in during
 * the last `months` months (entry_date) or it sold at least `minSales` times in that window
 * (`sales`: sale lines per code): a product that sells but is never reordered still needs restocking.
 * Inactive ones are left out unless asked for.
 * Sorted by department, then the group's place in the rule list, then code (as in the inventory, so sizes of one product stay together in order).
 */
export function belowMinimum<T extends Stocked>(
  products: T[],
  rules: StockRule[],
  { months = 6, includeInactive = false, now = Date.now(), sales, minSales = 3, overrides, showExcluded = false }: {
    months?: number; includeInactive?: boolean; now?: number; sales?: Record<string, number>; minSales?: number;
    /** Exceptions by product code: they win over any rule. Excluded products are hidden unless `showExcluded`. */
    overrides?: Record<string, MinimumOverride>; showExcluded?: boolean;
  } = {},
): MinimumRow<T>[] {
  const since = new Date(now);
  since.setMonth(since.getMonth() - months);
  const cutoff = since.toISOString().slice(0, 10);
  const out: MinimumRow<T>[] = [];
  for (const product of products) {
    const override = overrides?.[product.code];
    if (override?.exclude && !showExcluded) continue;
    const natural = matchingRules(product, rules)[0];
    // Own minimum: still sorted where the rules would have put the product.
    const best = override?.min !== undefined
      ? { rule: { label: "Mínimo propio", department: product.code.slice(0, 2), min: override.min } as StockRule, index: natural?.index ?? 0 }
      : natural;
    if (!best || !(product.stock < best.rule.min)) continue;
    if (!includeInactive && !(product.entry_date && product.entry_date >= cutoff) && !((sales?.[product.code] ?? 0) >= minSales)) continue;
    out.push({ product, min: best.rule.min, rule: best.rule, ruleIndex: best.index, missing: best.rule.min - product.stock, override });
  }
  return out.sort(
    (a, b) =>
      a.rule.department.localeCompare(b.rule.department) || a.ruleIndex - b.ruleIndex || a.product.code.localeCompare(b.product.code),
  );
}
