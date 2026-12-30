import { BUSINESS_BRANCHES, type BusinessBranch } from "../types/businessBranch.types";
import type { OrderLine } from "../validations/purchase-order.validations";

/**
 * The same product written twice, once per store: one line holds the store's code but no quantity for it (it came from
 * the other store), another has that store's quantity under the same code. They are one line.
 */
export type Twins = { keep: OrderLine; drop: OrderLine; branch: BusinessBranch };

/** Once the warehouse counted a line its figures are not moved around. */
const touched = (l: OrderLine) => BUSINESS_BRANCHES.some((b) => l.counted?.[b] !== undefined || !!l.photo?.[b]);
const brings = (l: OrderLine, b: BusinessBranch) => (l.qty[b] ?? 0) > 0;

export function findTwins(lines: OrderLine[]): Twins[] {
  const out: Twins[] = [];
  const used = new Set<string>();
  for (const b of BUSINESS_BRANCHES) {
    for (const other of lines) {
      const code = other.links[b]?.code;
      if (!code || brings(other, b) || used.has(other.id) || other.found?.[b]) continue;
      const own = lines.find((l) => l.id !== other.id && !used.has(l.id) && brings(l, b) && l.links[b]?.code === code && !l.found?.[b] && BUSINESS_BRANCHES.every((x) => x === b || !brings(l, x)));
      // A dozen and a single are not added up.
      if (!own || touched(own) || touched(other) || own.unit !== other.unit || (own.pieces_per_unit ?? null) !== (other.pieces_per_unit ?? null)) continue;
      used.add(own.id).add(other.id);
      // A line shared out among codes stays, with its group.
      out.push(own.split ? { keep: own, drop: other, branch: b } : { keep: other, drop: own, branch: b });
    }
  }
  return out;
}

export const costsDiffer = ({ keep, drop }: Twins) => !!keep.cost && !!drop.cost && keep.cost !== drop.cost;

/** The order's lines with the pair made one. `cost`: the one she chose when they differ. */
export function joinTwins(lines: OrderLine[], { keep, drop }: Twins, cost?: number): OrderLine[] {
  const joined: Record<string, unknown> = { ...keep };
  for (const [field, value] of Object.entries(drop)) {
    if (field === "split" || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const mine = (joined[field] ?? {}) as Record<string, unknown>;
    const added = Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== undefined && mine[k] === undefined));
    joined[field] = { ...mine, ...added };
  }
  joined.cost = cost ?? keep.cost ?? drop.cost;
  joined.price = keep.price ?? drop.price;
  return lines.flatMap((l) => (l.id === drop.id ? [] : l.id === keep.id ? [joined as OrderLine] : [l]));
}
