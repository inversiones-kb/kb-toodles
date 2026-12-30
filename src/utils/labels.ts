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
