import type { CashByMethod, Currency, Dollars } from "./cash-methods";
import type { CashierMismatches } from "./mismatches";
import type { BusinessBranch } from "../types/businessBranch.types";
import type { DayShiftSummary } from "./today";

// The assistant's cards and its product search. Cards are built by the server from the same data the
// model reads, so the figures on screen never come from the model's own text.

type PerBranch = Partial<Record<BusinessBranch, number>>;
export type MoneyRow = { branch: BusinessBranch; label: string; money: CashByMethod; dollars?: Dollars };
export type ExpenseRow = { branch: BusinessBranch; day: string; description: string; amount: number; currency: string; cashier: string };

export type ProductItem = { code: string; name: string; stock: PerBranch; price: PerBranch };
export type SalesItem = { code: string; name: string; units: PerBranch; total: number };
export type LowItem = { code: string; name: string; stock: number; min: number; weekly: number };
export type OrderItem = { id: string; ref: string; supplier: string; status: string; lines: number; date: string; differences: number };

export type Card =
  | { type: "cajas"; day: string; shifts: DayShiftSummary[] }
  | { type: "productos"; title: string; total: number; items: ProductItem[] }
  | { type: "ventas"; title: string; from: string; to: string; units: PerBranch; items: SalesItem[]; months: { month: string; units: number }[] }
  | { type: "faltantes"; title: string; branch: BusinessBranch; total: number; items: LowItem[] }
  | { type: "pedir"; branch: BusinessBranch; groups: { name: string; total: number; items: { code: string; name: string; stock: number; need: number }[] }[] }
  | { type: "entradas"; from: string; to: string; open: boolean; only?: Currency; openToday: number; leftOpen: number; rows: MoneyRow[] }
  | { type: "descuadres"; from: string; to: string; people: CashierMismatches[] }
  | { type: "gastos"; from: string; to: string; rows: ExpenseRow[]; total: number }
  | { type: "pedidos"; title: string; orders: OrderItem[] };

export const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const FILLER = new Set(["de", "del", "la", "las", "el", "los", "y", "para"]);

/** The word and its other number: "lapices" also means "lapiz" (and the reverse), "foamis" means "foami". */
export function variants(word: string): string[] {
  const out = [word];
  if (word.length > 3 && word.endsWith("s")) out.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("ces")) out.push(`${word.slice(0, -3)}z`);
  else if (word.length > 4 && /[^aeiou]es$/.test(word)) out.push(word.slice(0, -2));
  else if (word.length > 3 && word.endsWith("z")) out.push(`${word.slice(0, -1)}ces`);
  return out;
}

/** Products whose code or name has every word of `text` (singular or plural, no accents). */
export function matchProducts<T extends { code: string; name: string }>(products: T[], text: string): T[] {
  const words = normalize(text)
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .map(variants);
  if (!words.length) return [];
  return products.filter((p) => {
    const hay = normalize(`${p.code} ${p.name}`);
    const tokens = hay.split(/[^a-z0-9]+/);
    // What she typed matches anywhere; the other forms only a whole word, or "lapices" would find "lapicero".
    return words.every(([typed, ...others]) => hay.includes(typed) || others.some((f) => tokens.some((t) => t === f || t === `${f}s` || t === `${f}es`)));
  });
}

/** One row per product: the two branches share a row only when code AND name agree. */
export function mergeByBranch(found: { branch: BusinessBranch; code: string; name: string; stock: number; price: number }[]): ProductItem[] {
  const rows = new Map<string, ProductItem>();
  for (const p of found) {
    const key = `${p.code}|${normalize(p.name)}`;
    const row = rows.get(key) ?? { code: p.code, name: p.name, stock: {}, price: {} };
    row.stock[p.branch] = p.stock;
    row.price[p.branch] = p.price;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

const OFFER = /\bsi (me )?(dices|das|indicas|quieres|buscas|necesitas|prefieres)\b|\bd[ií]melo\b|\bdime (cu[aá]l|qu[eé])\b|^¿(quieres|necesitas|te (gustar[ií]a|reviso|muestro))/i;

/** The model likes to end by offering more; the instruction alone doesn't stop it. */
export function withoutOffer(text: string): string {
  const parts = text.split(/(?<=[.!?])(\s+)/); // sentence, space, sentence, ...
  while (parts.length > 1 && OFFER.test(parts[parts.length - 1])) parts.splice(-2);
  return parts.join("");
}

/** What /api/assistant sends, one JSON per line, as the answer is built. */
export type AssistantEvent =
  | { type: "step"; label: string }
  | { type: "card"; card: Card }
  | { type: "text"; text: string }
  | { type: "done"; text: string }
  | { type: "error"; message: string };

const STEP_LABELS: Record<string, string> = {
  cajas: "Revisando las cajas…",
  productos: "Buscando en el inventario…",
  ventas: "Sumando las ventas…",
  stock_bajo: "Revisando el stock…",
  que_pedir: "Viendo qué conviene pedir…",
  pedidos: "Revisando los pedidos…",
  entradas: "Sumando lo que entró…",
  descuadres: "Comparando los descuadres…",
  gastos: "Revisando los gastos…",
};
export const stepLabel = (tool: string) => STEP_LABELS[tool] ?? "Consultando…";

/** Only whole sentences are shown while writing, so an offer never flashes and disappears. */
export const sentencesSoFar = (text: string) => withoutOffer(text.match(/^[\s\S]*[.!?](?=\s)/)?.[0] ?? "");

