import { isDecided, linkedTo, type LinkIndex } from "./link-index";
import { cleanName } from "./orders.utils";
import type { Currency as DebtCurrency } from "./debts";
import type { CashByMethod, Currency, Dollars } from "./cash-methods";
import type { CashierMismatches } from "./mismatches";
import type { OrderChange } from "./order-changes";
import type { BusinessBranch } from "../types/businessBranch.types";
import type { DayShiftSummary } from "./today";

// The assistant's cards and its product search. Cards are built by the server from the same data the
// model reads, so the figures on screen never come from the model's own text.

type PerBranch = Partial<Record<BusinessBranch, number>>;
type Owed = { currency: DebtCurrency; amount: number };
export type MoneyRow = { branch: BusinessBranch; label: string; money: CashByMethod; dollars?: Dollars };
export type ExpenseRow = { branch: BusinessBranch; day: string; description: string; amount: number; currency: string; cashier: string };

export type ProductItem = { code: string; name: string; stock: PerBranch; price: PerBranch; group?: string; family?: string };
export type SalesItem = { code: string; name: string; units: PerBranch; total: number; group?: string; family?: string };
export type LowItem = { code: string; name: string; stock: number; min: number; weekly: number; group?: string; family?: string };
export type OrderItem = { id: string; ref: string; supplier: string; status: string; lines: number; date: string; differences: number };

export type ProposalRow = {
  name: string;
  branch: BusinessBranch;
  removed?: boolean;
  qty?: number;
  unit?: string;
  pieces?: number | null;
  cost?: number | null;
  lastCost?: number;
  /** Not in ADN yet: the code reserved for it. */
  newCode?: string;
  before?: { qty: number; unit: string; cost: number | null };
};
/** What became of a proposed change; none while it waits. */
export type ProposalState = { status: "saved" | "dismissed" | "replaced" | "undone"; savedId?: string; /** Price changes: what happened, in words. */ result?: string };

/** One store's product in a price change. */
export type PriceItem = { branch: BusinessBranch; code: string; name: string; newName: string; from: number; /** The price code was not at the end of the name: what was done, to warn. */ nameNote?: string };
/** A price change inside a received order's batch: the new price is its own. */
export type BatchPrice = PriceItem & { price: number };

export type Card =
  | { type: "cajas"; day: string; shifts: DayShiftSummary[] }
  | { type: "productos"; title: string; total: number; items: ProductItem[] }
  | { type: "ventas"; title: string; from: string; to: string; units: PerBranch; items: SalesItem[]; months: { month: string; units: number }[] }
  | { type: "faltantes"; title: string; branch: BusinessBranch; total: number; items: LowItem[] }
  | { type: "pedir"; groups: { name: string; totals: { branch: BusinessBranch; total: number }[]; items: { name: string; family?: string; stores: { branch: BusinessBranch; code: string; stock: number; need: number }[] }[] }[] }
  | { type: "entradas"; from: string; to: string; open: boolean; only?: Currency; openToday: number; leftOpen: number; rows: MoneyRow[] }
  | { type: "descuadres"; from: string; to: string; people: CashierMismatches[] }
  | { type: "gastos"; from: string; to: string; rows: ExpenseRow[]; total: number }
  | { type: "pedidos"; title: string; orders: OrderItem[] }
  | { type: "deudas"; title: string; total: Owed[]; rows: { name: string; totals: Owed[]; overdue: boolean }[]; lines?: { kind: "debt" | "payment"; date: string; amount: number; currency: DebtCurrency; text: string }[] }
  | ({ type: "deuda"; id: string; kind: "debo" | "abono"; creditor: string; isNew: boolean; amount: number; currency: DebtCurrency; before: number; after: number; concept: string; date: string; cash: boolean; /** From an order's invoice: she picks on credit or cash. */ order?: { id: string; branch: string | null; photo: string; warning: string } } & Partial<ProposalState>)
  | ({ type: "precio"; id: string; price: number; item: PriceItem; note: string } & Partial<ProposalState>)
  | ({ type: "precios"; id: string; title: string; rows: BatchPrice[]; skipped: string[] } & Partial<ProposalState>)
  | ({ type: "propuesta"; id: string; orderId: string | null; title: string; supplier?: string; changes: OrderChange[]; rows: ProposalRow[]; total: number } & Partial<ProposalState>);

export const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const FILLER = new Set(["de", "del", "la", "las", "el", "los", "y", "para"]);

// How the catalog shortens or misspells words people write in full.
const CATALOG_WORDS: Record<string, string> = { escarchado: "escar", escarchada: "escar", escarchados: "escar", escarchadas: "escar", lectura: "lect", fucsia: "fuscia" };

/** The word and its other forms: "lapices" also means "lapiz" (and the reverse), "foamis" means "foami". */
export function variants(word: string): string[] {
  const out = [word];
  if (CATALOG_WORDS[word]) out.push(CATALOG_WORDS[word]);
  if (word.length > 3 && word.endsWith("s")) out.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("ces")) out.push(`${word.slice(0, -3)}z`);
  else if (word.length > 4 && /[^aeiou]es$/.test(word)) out.push(word.slice(0, -2));
  else if (word.length > 3 && word.endsWith("z")) out.push(`${word.slice(0, -1)}ces`);
  return out;
}

/**
 * Products whose code or name has every word of `text` (singular or plural, no accents). If none, a number
 * is taken as the price: she says "de 1000" and the name says "P1".
 */
export function matchProducts<T extends { code: string; name: string; price?: number; aliases?: string[] }>(products: T[], text: string): T[] {
  const words = normalize(text)
    // Said prices: "mil", "3 mil".
    .replace(/\b(\d+)\s+mil\b/g, "$1000")
    .replace(/\bmil\b/g, "1000")
    // Sizes are written "T-S", "T-28" in the catalog.
    .replace(/\btallas?\s+(?=(x*[sl]|m|\d)\b)/g, "t-")
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w));
  const named = (list: T[], wanted: string[]) => {
    const forms = wanted.map(variants);
    // A bare number has to be a whole measure in the name ("4", "x10", "125ml", "70x90"), or "4" would
    // find every product with a 4 somewhere in its code. Only a long one is looked up in the code.
    const hasNumber = (p: T, n: string) =>
      (n.length >= 5 && p.code.includes(n)) ||
      normalize(p.name)
        .split(/[^a-z0-9.]+/)
        .some((t) => new RegExp(`^(\\d+x|x)?${n}(x\\d+|[a-z]+)?$`).test(t));
    return list.filter((p) => {
      const hay = normalize(`${p.code} ${p.name} ${p.aliases?.join(" ") ?? ""}`);
      const tokens = hay.split(/[^a-z0-9]+/);
      // What she typed matches anywhere; the other forms only a whole word, or "lapices" would find "lapicero".
      return forms.every(([typed, ...others]) => (/^\d+$/.test(typed) ? hasNumber(p, typed) : hay.includes(typed)) || others.some((f) => tokens.some((t) => t === f || t === `${f}s` || t === `${f}es`)));
    });
  };
  if (!words.length) return [];
  const found = named(products, words);
  if (found.length) return found;
  const asPrice = (w: string) => (/^\$?(\d{3,}|\d{1,3}(\.\d{3})+)$/.test(w) ? Number(w.replace(/[$.]/g, "")) : null);
  const price = words.map(asPrice).find((n) => n !== null);
  const rest = words.filter((w) => asPrice(w) === null && w !== "a" && w !== "pesos");
  return price && rest.length ? named(products.filter((p) => p.price === price), rest) : [];
}

// Until both catalogs are cleaned up, the same product is written a bit differently in each store.
const EXTRA_WORDS = new Set(["imp"]);
const SPELLINGS: Record<string, string> = { lect: "lectura", fuscia: "fucsia" };

/** The name without what differs between stores: "IMP", the price code, word order, known misspellings. */
export const pairKey = (name: string) =>
  normalize(cleanName(name))
    // "50 MT" and "50MT" are the same measure.
    .replace(/(\d)\s+(mts?|cm|mm|gr|kg|ml|lts?)\b/g, "$1$2")
    // "-" stays inside a word: tint "7-3" is not "3-7".
    .split(/[^a-z0-9.-]+/)
    .filter((w) => w && !EXTRA_WORDS.has(w))
    .map((w) => SPELLINGS[w] ?? w)
    .sort()
    .join(" ");

type Found = { branch: BusinessBranch; code: string; name: string; stock: number; price: number };

/**
 * One row per product, with both stores side by side. Confirmed links first. The rest pair when the names
 * match (see pairKey) and the price does, or when there is a single one on each side, so a price that
 * differs shows as such; when in doubt (two candidates) they stay apart. Only for showing: nothing is written.
 */
export function mergeByBranch(found: Found[], links: LinkIndex = new Map()): ProductItem[] {
  const row = (items: Found[]): ProductItem => ({
    code: items[0].code,
    name: items.length > 1 ? items[0].name.replace(/\bIMP\s+/i, "") : items[0].name,
    stock: Object.fromEntries(items.map((p) => [p.branch, p.stock])),
    price: Object.fromEntries(items.map((p) => [p.branch, p.price])),
  });
  const rows: [string, ProductItem][] = [];
  const add = (items: Found[]) => rows.push([pairKey(items[0].name), row(items)]);

  const linked = new Set<Found>();
  const colon = new Map(found.filter((p) => p.branch === "colon").map((p) => [p.code, p]));
  for (const a of found.filter((p) => p.branch === "la-fria")) {
    const b = colon.get(linkedTo(links, "la-fria", a.code, "colon") ?? "");
    if (b) {
      add([a, b]);
      linked.add(a).add(b);
    }
  }

  const groups = new Map<string, Found[]>();
  for (const p of found) {
    if (linked.has(p)) continue;
    if (isDecided(links, p.branch, p.code)) add([p]);
    else groups.set(pairKey(p.name), [...(groups.get(pairKey(p.name)) ?? []), p]);
  }
  for (const group of groups.values()) {
    let left = group.filter((p) => p.branch === "la-fria");
    let right = group.filter((p) => p.branch === "colon");
    const take = (a: Found, b: Found) => {
      add([a, b]);
      left = left.filter((p) => p !== a);
      right = right.filter((p) => p !== b);
    };
    for (const a of [...left]) {
      const samePrice = right.filter((p) => p.price === a.price);
      if (samePrice.length === 1 && left.filter((p) => p.price === a.price).length === 1) take(a, samePrice[0]);
    }
    if (left.length === 1 && right.length === 1) take(left[0], right[0]);
    for (const p of [...left, ...right]) add([p]);
  }
  return rows.sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r);
}

const OFFER = /\bsi (me |lo |la )?(dices|das|indicas|quieres|buscas|necesitas|prefieres|nombras|escribes)\b|\bd[ií]melo\b|\bdime (cu[aá]l|qu[eé])\b|^¿(quieres|necesitas|te (gustar[ií]a|reviso|muestro))/i;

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
  deudas: "Revisando las cuentas por pagar…",
  preparar_deuda: "Preparando la anotación…",
  preparar_deuda_pedido: "Buscando la factura del pedido…",
  entradas: "Sumando lo que entró…",
  descuadres: "Comparando los descuadres…",
  gastos: "Revisando los gastos…",
  como_se_pide: "Viendo cómo se pide…",
  preparar_pedido: "Preparando el pedido…",
  preparar_precio: "Preparando el cambio de precio…",
  preparar_precios_pedido: "Preparando los precios del pedido…",
};
export const stepLabel = (tool: string) => STEP_LABELS[tool] ?? "Consultando…";

/** Only whole sentences are shown while writing, so an offer never flashes and disappears. */
export const sentencesSoFar = (text: string) => withoutOffer(text.match(/^[\s\S]*[.!?](?=\s)/)?.[0] ?? "");


const debtsIn = (cards: Card[] | undefined) => (cards ?? []).flatMap((c) => (c.type === "deuda" ? [c] : []));
const proposalsIn = (cards: Card[] | undefined) => (cards ?? []).flatMap((c) => (c.type === "propuesta" ? [c] : []));

const pricesIn = (cards: Card[] | undefined) => (cards ?? []).flatMap((c) => (c.type === "precio" ? [c] : []));
const batchesIn = (cards: Card[] | undefined) => (cards ?? []).flatMap((c) => (c.type === "precios" ? [c] : []));

/** What the model is told about the changes it proposed earlier: it only sees its own words otherwise. */
export function proposalNote(cards: Card[] | undefined): string {
  const prices = pricesIn(cards).map((c) => {
    const state = c.status === "saved" ? "ya aplicado" : c.status === "undone" ? "deshecho" : c.status ? "descartado" : "SIN aplicar todavía";
    return `\n[Nota de la app. Cambio de precio ${state}: ${c.item.name} (${c.item.branch}) de ${c.item.from} a ${c.price}]`;
  });
  const batches = batchesIn(cards).map((c) => {
    const state = c.status === "saved" ? "ya aplicados" : c.status === "undone" ? "deshechos" : c.status ? "descartados" : "SIN aplicar todavía";
    return `\n[Nota de la app. Precios del pedido ${c.title} ${state}: ${c.rows.length} productos]`;
  });
  const debts = debtsIn(cards).map((c) => {
    const state = c.status === "saved" ? "ya anotado" : c.status ? "descartado" : "SIN anotar todavía";
    return `\n[Nota de la app. ${c.kind === "abono" ? "Abono" : "Deuda"} ${state}: ${c.amount} ${c.currency} a ${c.creditor}]`;
  });
  return prices.join("") + batches.join("") + debts.join("") + proposalsIn(cards)
    .map((p) => {
      const state = p.status === "saved" ? "ya guardada" : p.status ? "descartada" : "SIN guardar todavía";
      const rows = p.rows.map((r) => `${r.name} (${r.branch}): ${r.removed ? "quitar" : `${r.qty} ${r.unit}${r.cost != null ? ` a ${r.cost}` : ""}`}`);
      return `\n[Nota de la app. Propuesta ${state}, ${p.orderId ? `borrador ${p.title}` : "pedido nuevo"}: ${rows.join("; ")}]`;
    })
    .join("");
}

/** Waiting proposals that the new ones cover entirely, so she can't save both. */
export function replacedBy(waiting: Card[] | undefined, fresh: Card[] | undefined): string[] {
  const next = proposalsIn(fresh);
  const key = (r: ProposalRow) => `${r.branch}|${r.name}`;
  // A newer price card for the same product takes the older one's place.
  const priced = new Set(pricesIn(fresh).map((c) => `${c.item.branch}|${c.item.code}`));
  const stale = pricesIn(waiting).filter((old) => !old.status && priced.has(`${old.item.branch}|${old.item.code}`));
  const covered = proposalsIn(waiting).filter((old) => !old.status && next.some((n) => n.orderId === old.orderId && old.rows.every((r) => n.rows.some((x) => key(x) === key(r)))));
  // A correction ("no, eran 300") takes the place of the card still waiting for the same account.
  // Two invoices of one supplier are two cards, not a correction.
  const of = (c: Extract<Card, { type: "deuda" }>) => `${c.kind}|${c.creditor}|${c.order ? `${c.order.id}|${c.order.branch}` : ""}`;
  const noted = new Set(debtsIn(fresh).map(of));
  const older = debtsIn(waiting).filter((old) => !old.status && noted.has(of(old)));
  return [...stale, ...covered, ...older].map((p) => p.id);
}
