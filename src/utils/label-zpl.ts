import { LabelCell, LabelItem, labelRows, LABELS_PER_ROW } from "./labels";
import { LOGO, SCISSORS } from "./label-logo";

/**
 * The strip in the printer's own language (ZPL), for a 203 dpi printer (8 dots a mm): three 32 x 25 mm labels, 2 mm
 * from the edge and 2 mm between them. Each row is one "label" to the printer: it finds the next cut by itself.
 */
const CELL = 256;
const HEIGHT = 200;
/**
 * Where each store's printer puts the drawing, in dots (8 a mm): measured on its own labels. La Fría's draws to the
 * right, so it starts left of its edge; Colón's (2026-12-31) came out 1.5 mm to the left of that. Both a bit high.
 */
const OFFSET = { "la-fria": { left: -6, top: 8 }, colon: { left: 8, top: 8 } };
const STEP = CELL + 16;

/** `^` and `~` start commands: nothing typed in a product's name may give the printer an order. */
const safe = (text: string) => text.replace(/[\^~\\]/g, " ");
// The printer has no negative positions: what starts before its edge is narrowed on both sides, so it stays centred.
const text = (x: number, y: number, size: number, width: number, lines: number, align: "C" | "L", value: string) =>
  `^FO${Math.max(0, x)},${y}^A0N,${size},${size}^FB${width + 2 * Math.min(0, x)},${lines},0,${align}^FD${safe(value)}^FS`;

function cell(x: number, label: NonNullable<LabelCell>) {
  const name = fit(safe(label.name), CELL - 100, [[24, 3], [20, 4], [18, 4]]);
  // Code 128: 11 modules a character, plus start, check and stop; 2 dots a module.
  const bars = (11 * (label.code.length + 3) + 2) * 2;
  return (
    `^FO${x + 8},0${LOGO.zpl}^FS` +
    name.lines.map((line, i) => `^FO${x + 96},${12 + i * name.size}^A0N,${name.size},${name.size}^FD${line}^FS`).join("") +
    `^FO${x + Math.max(0, Math.round((CELL - bars) / 2))},92^BY2^BCN,60,N,N,N^FD${safe(label.code)}^FS` +
    text(x, 160, 24, CELL, 1, "C", label.code)
  );
}

/**
 * The name in whole lines that fit, at the biggest size that holds all of it. The printer must never wrap on its own:
 * what does not fit its line count is printed on top of the last line.
 */
export function fit(name: string, width: number, sizes: [size: number, lines: number][], charWidth = 0.54) {
  let out = { size: 0, lines: [] as string[] };
  for (const [size, max] of sizes) {
    const per = Math.floor(width / (size * charWidth));
    const lines: string[] = [];
    for (const word of name.split(/\s+/).filter(Boolean).flatMap((w) => w.match(new RegExp(`.{1,${per}}`, "g"))!)) {
      const last = lines[lines.length - 1];
      if (last !== undefined && last.length + word.length < per) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    out = { size, lines };
    if (lines.length <= max) return out;
  }
  // Too long even at the smallest: the end stays, it carries the size and the price code; dots show what was left out.
  const max = sizes[sizes.length - 1][1];
  const head = out.lines.slice(0, max - 1);
  const room = Math.floor(width / (out.size * charWidth)) - 3;
  if (head.length) head[head.length - 1] = `${head[head.length - 1].slice(0, room).trimEnd()}...`;
  return { size: out.size, lines: [...head, out.lines[out.lines.length - 1]] };
}

/** Whose goods the strip is. */
export type LabelOrder = { supplier: string; date: string };

export const labelOrder = (order: { supplier?: string; created_at?: string; arrival?: Partial<Record<keyof typeof OFFSET, { at: string }>> }, branch: keyof typeof OFFSET): LabelOrder => {
  const at = order.arrival?.[branch]?.at ?? order.created_at;
  return { supplier: order.supplier || "Sin proveedor", date: at ? new Date(at).toLocaleDateString("es-VE", { timeZone: "America/Caracas", day: "2-digit", month: "2-digit", year: "numeric" }) : "" };
};

/** Centred lines on one label (a wider letter estimate, as each one must fit on its own): their height, and them at any y. */
function block(x: number, value: string, sizes: [number, number][], width = CELL - 8) {
  const { size, lines } = fit(safe(value), width, sizes, 0.6);
  return { height: size * lines.length, at: (y: number) => lines.map((line, i) => text(x + 4, y + i * size, size, CELL - 8, 1, "C", line)).join("") };
}

/** Where one product's strip is cut from the one before: a thick dashed line with scissors on each of the three labels. */
function cut(left: number) {
  const icons = Array.from({ length: LABELS_PER_ROW }, (_, i) => Math.max(0, left + 14) + i * STEP);
  // Dashes go from each pair of scissors to the next, and from the last one to the edge of the strip.
  return icons
    .map((x, i) => {
      const end = icons[i + 1] ?? left + 794;
      const dashes = Array.from({ length: Math.floor((end - x - 48) / 22) }, (_, d) => `^FO${x + 48 + d * 22},18^GB14,4,4^FS`);
      return `^FO${x},0${SCISSORS}^FS` + dashes.join("");
    })
    .join("");
}

/**
 * The strip's own heading: which product it is, how many and from whom. The code sits in a thick frame in the middle and
 * the frame's top and bottom go on as bars over the other two labels, so where a product starts is seen from far
 * (little ink: easy on the printer's head).
 */
function header(item: LabelItem, left: number, top: number, order?: LabelOrder) {
  const [a, b, c] = Array.from({ length: LABELS_PER_ROW }, (_, i) => left + i * STEP);
  const height = HEIGHT - 12 - top;
  const mid = top + Math.round(height / 2);
  const name = block(a, item.name, [[30, 3], [26, 4], [22, 4], [18, 5]]);
  const from = order && block(c, `PROV. ${order.supplier}`, [[22, 1], [18, 2], [15, 2]]);
  const qtyY = mid - Math.round((from ? 90 + from.height : 76) / 2) - 2;
  const edge = (x: number, y: number, h: number, thick: number) => `^FO${Math.max(0, x + 10)},${y}^GB${CELL - 20},${h},${thick}^FS`;
  return (
    [a, c].map((x) => edge(x, top, 14, 14) + edge(x, top + height - 14, 14, 14)).join("") +
    edge(b, top, height, 14) +
    text(b, mid - 45, 70, CELL, 1, "C", item.code) + text(b, mid + 30, 28, CELL, 1, "C", "EMPIEZA") +
    name.at(mid - Math.round(name.height / 2)) +
    text(c, qtyY, 60, CELL, 1, "C", String(item.qty)) + text(c, qtyY + 56, 22, CELL, 1, "C", "unidades") +
    (from ? `^FO${c + 24},${qtyY + 82}^GB${CELL - 48},2,2^FS` + from.at(qtyY + 90) : "")
  );
}

/** First row of a strip with several products: whose order it is and what should come out. */
function cover(items: LabelItem[], left: number, order: LabelOrder) {
  const [a, b, c] = Array.from({ length: LABELS_PER_ROW }, (_, i) => left + i * STEP);
  const units = items.reduce((sum, item) => sum + item.qty, 0);
  // Narrower than a label: it sits inside a frame.
  const name = block(b, order.supplier, [[40, 2], [30, 3], [24, 4], [20, 5], [18, 6]], CELL - 48);
  const nameY = HEIGHT / 2 - Math.round((42 + name.height) / 2);
  return (
    // A thick frame on all three: the cover weighs more than any product's heading.
    [a, b, c].map((x) => `^FO${Math.max(0, x + 10)},8^GB${CELL - 20},180,14^FS`).join("") +
    `^FO${Math.max(0, a + 88)},32${LOGO.zpl}^FS` + text(a, 138, 36, CELL, 1, "C", "PEDIDO") +
    text(b, nameY, 26, CELL, 1, "C", "PROVEEDOR:") + name.at(nameY + 42) +
    // Two big figures side by side with their word, and the date under a line.
    [[items.length, "productos"] as const, [units, "etiquetas"] as const]
      .map(([n, word], i) => text(c + 24 + i * 104, 34, 56, 104, 1, "C", String(n)) + text(c + 24 + i * 104, 92, 20, 104, 1, "C", word))
      .join("") +
    `^FO${c + CELL / 2},36^GB2,74,2^FS^FO${c + 36},126^GB${CELL - 72},2,2^FS` +
    text(c, 142, 22, CELL, 1, "C", `FECHA ${order.date}`)
  );
}

/** With one product the strip needs no cutting; with several, each heading says where to cut. */
export function labelsZpl(items: LabelItem[], branch: keyof typeof OFFSET = "la-fria", order?: LabelOrder): string {
  const { left, top } = OFFSET[branch];
  const printed = items.filter((item) => item.qty > 0);
  const several = printed.length > 1;
  const rows = labelRows(printed).map((row) =>
    "separator" in row ? (several ? cut(left) : "") + header(row.separator, left, several ? 40 : 16, order) : row.cells.map((label, i) => (label ? cell(left + i * STEP, label) : "")).join(""),
  );
  return [...(several && order ? [cover(printed, left, order)] : []), ...rows].map((body) => `^XA^CI28^MNY^PW800^LL${HEIGHT}^LH0,${top}${body}^XZ\n`).join("");
}
