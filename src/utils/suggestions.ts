import { matchingRules, type MinimumRow, type SalesInfo, type StockRule, weeklyPace } from "./stock-minimums";

// "Por pedir": a SHORT list of what is worth ordering now, grouped by product group. It is meant to
// help, not to repeat the whole minimums list: only products that really sell, only a few groups.

export const MAX_GROUPS = 5;
export const MAX_PER_GROUP = 10;
/** A product selling less than this per week stays in the minimums list, not in the suggestions. */
export const MIN_WEEKLY_PACE = 0.5;
export const SNOOZE_DAYS = 14;

type Product = { code: string; name: string; price: number; stock: number };
export type Pending = { way: number; deposit: number; unknown: boolean };

export type Suggestion<T extends Product> = {
  product: T;
  /** Pieces to reach the desired stock, discounting what is already on the way or in the warehouse. */
  need: number;
  /** What it sells per week today (not adjusted for the season). */
  pace: number;
  /** How much more (or less) than today the coming weeks are expected to sell (1 = the same). */
  season: number;
  /** Sales value at risk per week (COP); doubled when already out of stock. */
  score: number;
};
export type SuggestionGroup<T extends Product> = {
  key: string;
  items: Suggestion<T>[];
  /** The other products of the group that also qualify, beyond the ones suggested. */
  rest: Suggestion<T>[];
  out: number;
  score: number;
};

/** A product's group: a named group of the rules (Pointer, Lapiceros…), else its department. */
export const groupName = (product: { code: string; name: string; price: number }, rules: StockRule[], department: (prefix: string) => string) => {
  const rule = matchingRules(product, rules)[0]?.rule;
  return rule?.words ? rule.label : department(product.code.slice(0, 2));
};

type Options = {
  sales: Record<string, SalesInfo>;
  pending: Record<string, Pending>;
  /** Codes not to suggest: snoozed, or already in a draft order. */
  skip: Set<string>;
  months?: number;
};

/** The products of one store worth ordering now, each with how much. */
export function suggest<T extends Product>(rows: MinimumRow<T & { entry_date: string | null }>[], { sales, pending, skip, months = 6 }: Options) {
  return rows.flatMap((row) => {
    const { product, desired, min } = row;
    const sold = sales[product.code];
    if (skip.has(product.code) || !sold) return [];
    const pace = weeklyPace(sold.u, months, sold.o ?? 0);
    const weekly = pace * row.season; // what the coming weeks are expected to sell
    if (weekly < MIN_WEEKLY_PACE) return [];
    const p = pending[product.code];
    const coming = p ? p.way + p.deposit : 0;
    if (p?.unknown || product.stock + coming >= min) return [];
    const need = Math.ceil(desired - Math.max(0, product.stock) - coming);
    if (need <= 0) return [];
    const score = weekly * product.price * (product.stock <= 0 ? 2 : 1);
    return [{ row, suggestion: { product, need, pace, season: row.season, score } as Suggestion<T> }];
  });
}

export function suggestGroups<T extends Product>(
  rows: MinimumRow<T & { entry_date: string | null }>[],
  { groupOf, ...options }: Options & { groupOf: (row: MinimumRow<T & { entry_date: string | null }>) => string },
): { groups: SuggestionGroup<T>[]; otherGroups: number } {
  const byGroup = new Map<string, Suggestion<T>[]>();
  for (const { row, suggestion } of suggest(rows, options)) {
    const key = groupOf(row);
    byGroup.set(key, [...(byGroup.get(key) ?? []), suggestion]);
  }
  const all = [...byGroup].map(([key, found]) => {
    const sorted = found.sort((a, b) => b.score - a.score);
    const items = sorted.slice(0, MAX_PER_GROUP);
    return {
      key,
      items,
      rest: sorted.slice(MAX_PER_GROUP),
      out: items.filter((i) => i.product.stock <= 0).length,
      score: items.reduce((s, i) => s + i.score, 0),
    };
  });
  all.sort((a, b) => b.score - a.score);
  return { groups: all.slice(0, MAX_GROUPS), otherGroups: Math.max(0, all.length - MAX_GROUPS) };
}
