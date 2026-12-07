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
/**
 * Sale lines (`n`), units (`u`) and days out of stock (`o`) of a product over the sales window, plus
 * what it sold a year ago: in the 6 weeks ahead (`f`) and in the 26 weeks before that (`b`).
 */
export type SalesInfo = { n: number; u: number; o?: number; f?: number; b?: number };
/** Where a row's minimum came from: the product's own exception, its sales, or its group's rule. */
export type MinimumSource = "propio" | "ventas" | "regla";
export type MinimumRow<T> = {
  product: T; min: number; rule: StockRule; ruleIndex: number; missing: number; override?: MinimumOverride;
  source: MinimumSource; ruleMin: number;
  /** Season factor applied to the pace (1 = none). */
  season: number;
  /** Stock to aim for when ordering: `orderWeeks` of the seasonal pace, never below the minimum. */
  desired: number;
};

const WEEKS_PER_MONTH = 30.4 / 7;
export const COVER_WEEKS = 3; // weeks of sales to keep on hand: supplier lead time plus a margin
export const MIN_SALE_LINES = 3; // fewer sales than this say too little about a product's pace

const MIN_WEEKS_IN_STOCK = 4; // a product in stock for less than this says too little: don't inflate its pace

/**
 * Units per week over the window, counting only the weeks the product had stock: while it was out
 * it could not sell, so averaging those weeks in would make a popular product look slow.
 */
export function weeklyPace(units: number, months: number, outDays = 0): number {
  const weeks = Math.max(months * WEEKS_PER_MONTH - outDays / 7, MIN_WEEKS_IN_STOCK);
  return units / weeks;
}

/** Minimum from sales: `coverWeeks` of the weekly pace (times the season's factor), rounded up, never below 2. */
export function salesMinimum(units: number, months: number, outDays = 0, coverWeeks = COVER_WEEKS, season = 1): number {
  return Math.max(2, Math.ceil(weeklyPace(units, months, outDays) * season * coverWeeks));
}

// Season: how the next 6 weeks sold last year compared with the 26 before them, per group (a single
// product is too noisy). Groups with little history stay at 1 (no adjustment).
const SEASON_FWD_WEEKS = 6;
const SEASON_BASE_WEEKS = 26;
const SEASON_MIN_BASE_UNITS = 200;
const SEASON_RANGE = [0.5, 3] as const;
export const ORDER_WEEKS = 6; // weeks of sales an order should leave on hand ("deseado")

const groupKeyOf = (p: RuleProduct, rules: StockRule[]) => {
  const m = matchingRules(p, rules)[0];
  return m ? `${m.rule.department}|${m.rule.label}` : p.code.slice(0, 2);
};

/** Season factor per group key (see groupKeyOf): above 1 means the coming weeks usually sell more. */
export function seasonIndexes(products: RuleProduct[], sales: Record<string, SalesInfo> | undefined, rules: StockRule[]) {
  const sums = new Map<string, { f: number; b: number }>();
  const keys = new Map<string, string>();
  for (const p of products) {
    const s = sales?.[p.code];
    if (!s || s.f === undefined || s.b === undefined) continue;
    const key = groupKeyOf(p, rules);
    keys.set(p.code, key);
    const acc = sums.get(key) ?? { f: 0, b: 0 };
    acc.f += s.f;
    acc.b += s.b;
    sums.set(key, acc);
  }
  const index = new Map<string, number>();
  for (const [key, { f, b }] of sums) {
    const raw = b >= SEASON_MIN_BASE_UNITS ? f / SEASON_FWD_WEEKS / (b / SEASON_BASE_WEEKS) : 1;
    index.set(key, Math.min(SEASON_RANGE[1], Math.max(SEASON_RANGE[0], raw)));
  }
  return { index, keyOf: (p: RuleProduct) => keys.get(p.code) ?? groupKeyOf(p, rules) };
}

type Stocked = RuleProduct & { stock: number; entry_date: string | null };

/**
 * Products below their minimum. A product is "active" when a reception note brought it in during
 * the last `months` months (entry_date) or it sold at least `minSales` times in that window
 * (`sales`: lines and units per code): a product that sells but is never reordered still needs restocking.
 * The minimum is, first match wins: the product's own exception, `coverWeeks` of its sales when it has
 * at least MIN_SALE_LINES sales (`bySales`), else its group's rule.
 * Inactive ones are left out unless asked for.
 * Sorted by department, then the group's place in the rule list, then code (as in the inventory, so sizes of one product stay together in order).
 */
export function belowMinimum<T extends Stocked>(
  products: T[],
  rules: StockRule[],
  { months = 6, includeInactive = false, now = Date.now(), sales, minSales = 3, bySales = true, coverWeeks = COVER_WEEKS, seasonal = true, orderWeeks = ORDER_WEEKS, overrides, showExcluded = false }: {
    months?: number; includeInactive?: boolean; now?: number; sales?: Record<string, SalesInfo>; minSales?: number; bySales?: boolean; coverWeeks?: number; seasonal?: boolean; orderWeeks?: number;
    /** Exceptions by product code: they win over any rule. Excluded products are hidden unless `showExcluded`. */
    overrides?: Record<string, MinimumOverride>; showExcluded?: boolean;
  } = {},
): MinimumRow<T>[] {
  const since = new Date(now);
  since.setMonth(since.getMonth() - months);
  const cutoff = since.toISOString().slice(0, 10);
  const out: MinimumRow<T>[] = [];
  const season = seasonal ? seasonIndexes(products, sales, rules) : null;
  for (const product of products) {
    const override = overrides?.[product.code];
    if (override?.exclude && !showExcluded) continue;
    const natural = matchingRules(product, rules)[0];
    const sold = sales?.[product.code];
    // A product with no rule still gets a minimum from its sales; the group is its department's.
    const rule = natural?.rule ?? ({ label: "Por ventas", department: product.code.slice(0, 2), min: 0 } as StockRule);
    let min = rule.min;
    let source: MinimumSource = "regla";
    const factor = season?.index.get(season.keyOf(product)) ?? 1;
    const hasPace = !!sold && sold.n >= MIN_SALE_LINES && sold.u > 0;
    if (override?.min !== undefined) [min, source] = [override.min, "propio"];
    else if (bySales && hasPace) [min, source] = [salesMinimum(sold.u, months, sold.o ?? 0, coverWeeks, factor), "ventas"];
    if (!(min > 0) || !(product.stock < min)) continue;
    const desired = hasPace ? Math.max(min, Math.ceil(weeklyPace(sold.u, months, sold.o ?? 0) * factor * orderWeeks)) : min;
    if (!includeInactive && !(product.entry_date && product.entry_date >= cutoff) && !((sold?.n ?? 0) >= minSales)) continue;
    out.push({ product, min, rule, ruleIndex: natural?.index ?? 0, missing: min - product.stock, override, source, ruleMin: rule.min, season: factor, desired });
  }
  return out.sort(
    (a, b) =>
      a.rule.department.localeCompare(b.rule.department) || a.ruleIndex - b.ruleIndex || a.product.code.localeCompare(b.product.code),
  );
}
