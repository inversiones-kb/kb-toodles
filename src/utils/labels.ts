import type { BusinessBranch } from "@/types/businessBranch.types";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { countedUnits, expectedUnits } from "./orders.utils";

export const LABELS_PER_ROW = 3;

export type LabelItem = { code: string; name: string; qty: number };
export type LabelCell = { code: string; name: string } | null;
export type LabelRow = { separator: LabelItem } | { cells: LabelCell[] };

/** The strip as it comes out: before each product a separator row, and each product starts on a new row. */
export function labelRows(items: LabelItem[]): LabelRow[] {
  return items
    .filter((item) => item.qty > 0)
    .flatMap((item) => [
      { separator: item },
      ...Array.from({ length: Math.ceil(item.qty / LABELS_PER_ROW) }, (_, row) => ({
        cells: Array.from({ length: LABELS_PER_ROW }, (_, i) => (row * LABELS_PER_ROW + i < item.qty ? { code: item.code, name: item.name } : null)),
      })),
    ]);
}

/** What to label after an order arrives in a store: one label per unit that really came in. */
export function orderLabels(lines: OrderLine[], branch: BusinessBranch): { items: { code: string; qty: number }[]; missing: string[] } {
  const items = new Map<string, number>();
  const missing: string[] = [];
  for (const line of lines) {
    // Her correction in the review wins; then what was counted; then what was ordered.
    const qty = (line.received?.[branch] !== undefined ? expectedUnits(line, branch, true) : (countedUnits(line, branch) ?? expectedUnits(line, branch, false))) ?? 0;
    const code = line.links[branch]?.code;
    if (!qty) continue;
    if (code) items.set(code, (items.get(code) ?? 0) + qty);
    else missing.push(line.description);
  }
  return { items: [...items].map(([code, qty]) => ({ code, qty })), missing };
}
