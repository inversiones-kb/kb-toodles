import { LabelCell, LabelItem, labelRows, LABELS_PER_ROW } from "./labels";
import { LOGO } from "./label-logo";

/**
 * The strip in the printer's own language (ZPL), for a 203 dpi printer (8 dots a mm): three 32 x 25 mm labels, 2 mm
 * from the edge and 2 mm between them. Each row is one "label" to the printer: it finds the next cut by itself.
 */
const CELL = 256;
const HEIGHT = 200;
/** 2 mm of margin, less the 2.75 mm the depot printer draws to the right. Heights are also 1 mm up: it draws low. */
const LEFT = -6;
const STEP = CELL + 16;

/** `^` and `~` start commands: nothing typed in a product's name may give the printer an order. */
const safe = (text: string) => text.replace(/[\^~\\]/g, " ");
// The printer has no negative positions: what starts before its edge is narrowed on both sides, so it stays centred.
const text = (x: number, y: number, size: number, width: number, lines: number, align: "C" | "L", value: string) =>
  `^FO${Math.max(0, x)},${y}^A0N,${size},${size}^FB${width + 2 * Math.min(0, x)},${lines},0,${align}^FD${safe(value)}^FS`;

function cell(x: number, label: NonNullable<LabelCell>) {
  // Code 128: 11 modules a character, plus start, check and stop; 2 dots a module.
  const bars = (11 * (label.code.length + 3) + 2) * 2;
  return (
    `^FO${x + 8},0${LOGO.zpl}^FS` +
    text(x + 96, 12, 24, CELL - 100, 3, "L", label.name) +
    `^FO${x + Math.max(0, Math.round((CELL - bars) / 2))},92^BY2^BCN,60,N,N,N^FD${safe(label.code)}^FS` +
    text(x, 160, 24, CELL, 1, "C", label.code)
  );
}

/** Black bars top and bottom: where the next product starts is seen from far. */
function separator(item: LabelItem) {
  const bars = (x: number) => [0, 156].map((y) => `^FO${Math.max(0, x)},${y}^GB${CELL + Math.min(0, x)},28,28^FS`).join("");
  const [a, b, c] = Array.from({ length: LABELS_PER_ROW }, (_, i) => LEFT + i * STEP);
  return (
    bars(a) + text(a, 58, 52, CELL, 1, "C", item.code) + text(a, 118, 22, CELL, 1, "C", "EMPIEZA") +
    bars(b) + text(b + 4, 48, 28, CELL - 8, 3, "C", item.name) +
    bars(c) + text(c, 50, 72, CELL, 1, "C", String(item.qty)) + text(c, 124, 22, CELL, 1, "C", "unidades")
  );
}

export function labelsZpl(items: LabelItem[]): string {
  return labelRows(items)
    .map((row) => {
      const body = "separator" in row ? separator(row.separator) : row.cells.map((label, i) => (label ? cell(LEFT + i * STEP, label) : "")).join("");
      return `^XA^CI28^MNY^PW800^LL${HEIGHT}^LH0,0${body}^XZ\n`;
    })
    .join("");
}
