import type { BusinessBranch } from "../types/businessBranch.types";
import type { OrderLine } from "../validations/purchase-order.validations";
import { linePieces } from "./invoice-match";

/**
 * One invoice row that is several of our codes (sizes, colors, boy and girl…): one line per code, same cost.
 * With the supplier's quantities each line is like any other. Without them ("surtido") each gets an even share and
 * `split.mix`: only the total is the invoice's, and the store's count says how it really came (`settleMix`).
 */

/** What there is to hand out, in the unit the new lines will have: single pieces when a dozen or box says how many. */
export function splitTotal(l: OrderLine, b: BusinessBranch) {
  const per = linePieces(l);
  return per && per > 1 ? { total: l.qty[b]! * per, per, unit: "und" } : { total: l.qty[b]!, per: 1, unit: l.unit };
}

export type Pick = { code: string; name: string; /** null: surtido. */ qty: number | null };

/** The lines that replace `l` in the whole order. The other store keeps its own part of the original line. */
export function splitLine(l: OrderLine, b: BusinessBranch, picks: Pick[], newId: () => string): OrderLine[] {
  const { total, per, unit } = splitTotal(l, b);
  const mix = picks.every((p) => p.qty === null);
  const share = Math.floor(total / picks.length);
  const group = newId();
  const source = l.source?.[b];
  const children: OrderLine[] = picks.map((p, i) => ({
    id: newId(),
    description: p.name,
    group: l.group,
    links: { [b]: { code: p.code, name: p.name } },
    qty: { [b]: mix ? share + (i < total - share * picks.length ? 1 : 0) : p.qty! },
    unit,
    pieces_per_unit: per > 1 ? null : l.pieces_per_unit,
    ...(l.cost ? { cost: Math.round(l.cost / per) } : {}),
    ...(l.price ? { price: l.price } : {}),
    note: l.note,
    ...(source ? { source: { [b]: source } } : {}),
    split: { id: group, total, mix, text: l.description },
  }));
  const rest = { ...l, qty: { ...l.qty, [b]: undefined }, links: { ...l.links, [b]: undefined } };
  return Object.values(rest.qty).some(Boolean) ? [rest, ...children] : children;
}

/**
 * A quantity she corrects on a split row. With `id`, that code's share, and the row adds up to the new sum; without,
 * the row's total of a "surtido", handed out evenly again.
 */
export function fixQty(group: OrderLine[], b: BusinessBranch, qty: number, id?: string): OrderLine[] {
  const share = Math.floor(qty / group.length);
  const lines = group.map((l, i) => ({ ...l, qty: { ...l.qty, [b]: id ? (l.id === id ? qty : l.qty[b]!) : share + (i < qty - share * group.length ? 1 : 0) } }));
  const total = id ? lines.reduce((sum, l) => sum + l.qty[b]!, 0) : qty;
  return lines.map((l) => ({ ...l, split: { ...l.split!, total } }));
}

/** The split row as one line again, to share it out another way. */
export function joinSplit(group: OrderLine[], b: BusinessBranch): OrderLine {
  const [first] = group;
  return { ...first, description: first.split!.text ?? first.description, links: {}, qty: { [b]: first.split!.total }, split: undefined };
}

/**
 * The group's lines shared out again. A code that stays keeps the cost and price she gave it; with a single code the row
 * is one ordinary line again.
 */
export function splitAgain(group: OrderLine[], b: BusinessBranch, picks: Pick[], newId: () => string): OrderLine[] {
  const whole = joinSplit(group, b);
  const made = splitLine(whole, b, picks.length === 1 ? [{ ...picks[0], qty: group[0].split!.total }] : picks, newId).map((l) => {
    const old = group.find((x) => x.links[b]?.code === l.links[b]!.code);
    return old ? { ...l, cost: old.cost, price: old.price } : l;
  });
  return picks.length === 1 ? made.map((l) => ({ ...l, split: undefined })) : made;
}

/**
 * Surtido lines after the store counted all of them: each takes what was counted, and only the difference with the
 * invoice's total stays as a difference (on the biggest ones). A code of which nothing came leaves the order.
 * Returns the same array when there is nothing to change.
 */
export function settleMix(lines: OrderLine[], b: BusinessBranch): OrderLine[] {
  const next = new Map<string, number>();
  const groups = new Set(lines.flatMap((l) => (l.split?.mix && l.qty[b] ? [l.split.id] : [])));
  for (const id of groups) {
    const mine = lines.filter((l) => l.split?.id === id && l.qty[b]);
    if (mine.some((l) => l.counted?.[b] === undefined || l.recount?.[b])) continue;
    const counted = mine.map((l) => ({ id: l.id, n: l.counted![b]! + (l.merged?.[b] ?? 0) })).sort((x, y) => y.n - x.n);
    let missing = mine[0].split!.total - counted.reduce((sum, c) => sum + c.n, 0);
    // Nothing counted at all is for her to see as it is, not to erase.
    if (counted[0].n === 0) continue;
    for (const c of counted) {
      // A code that was counted never leaves the order, however much the others came over.
      const qty = Math.max(c.n > 0 ? 1 : 0, c.n + missing);
      missing -= qty - c.n;
      next.set(c.id, qty);
    }
  }
  if (![...next].some(([id, qty]) => lines.find((l) => l.id === id)!.qty[b] !== qty)) return lines;
  return lines.flatMap((l) => {
    const qty = next.get(l.id);
    if (qty === undefined) return [l];
    return qty > 0 ? [{ ...l, qty: { ...l.qty, [b]: qty } }] : [];
  });
}

/**
 * The same split after the store counted (the review): she says how many of the count are each code, so the new lines
 * arrive already counted, with the photo of the row they came from. The invoice's total stays as what should arrive.
 */
export function splitCounted(made: OrderLine[], b: BusinessBranch, amounts: Record<string, number>, from: OrderLine): OrderLine[] {
  return made.map((l) => {
    const code = l.links[b]?.code;
    if (!code || !l.qty[b]) return l;
    return { ...l, counted: { [b]: amounts[code] }, ...(from.photo?.[b] ? { photo: { [b]: from.photo[b] }, photo_at: { [b]: from.photo_at?.[b] } } : {}) };
  });
}
