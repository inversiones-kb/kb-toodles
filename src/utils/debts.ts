// Accounts payable (owner decision 2027-01-01, app admin only). The app only records: it never pays anything.
// A debt has its own currency and its balance is kept in it; a payment made in another currency also says what was
// handed over, so the rate is the one agreed that day and never one of the system's.

import { formatNumber } from "./number-input";
import { supplierKey } from "./orders.utils";

export const CURRENCIES = ["USD", "COP", "BS"] as const;
export type Currency = (typeof CURRENCIES)[number];

export type Payment = {
  id: string;
  /** What it takes off the debt, in the debt's currency. */
  amount: number;
  /** What was handed over, only when it was another currency. */
  paid: { amount: number; currency: Currency } | null;
  date: string;
  note: string;
  by: string;
  /** When it was written; the parts of one payment to a creditor share it. */
  at?: string;
  /** The proof she scanned, in Storage, and its short-lived link. */
  photo?: string;
  photo_url?: string;
};

export type Debt = {
  id: string;
  creditor: string;
  concept: string;
  amount: number;
  currency: Currency;
  /** The invoice's day, "2026-12-15"; decides which debt a payment to the creditor takes first. */
  date?: string;
  /** "2027-02-15" or "". */
  due: string;
  order_id: string | null;
  /** Store whose invoice this is, when it came from an order with one per store. */
  branch: string | null;
  created_at: string;
  payments: Payment[];
  photo?: string;
  photo_url?: string;
};

/** One store's scanned invoice of one order. */
export type OrderInvoice = { order_id: string; branch: string | null; supplier: string; number: string; date: string; currency: Currency; photo: string; photo_url?: string; amount: number; sum: number; written: number; differs: boolean };

const USUAL = ["Mercancía", "Préstamo", "Alquiler", "Servicios", "Flete", "Impuestos"];

/** Quick picks for the concept: what she wrote lately first (newest first), then the usual ones. Invoice numbers are no concept. */
export function concepts(debts: Pick<Debt, "concept" | "created_at">[], max = 8): string[] {
  const own = [...debts].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((d) => d.concept).filter((c) => c && c !== "Pedido" && !/^factura\b/i.test(c));
  const seen = new Map<string, string>();
  // "prestamo" and "Préstamo" are one, shown as the usual spelling when there is one.
  for (const c of [...own.slice(0, 20), ...USUAL]) {
    const key = supplierKey(c);
    if (!seen.has(key)) seen.set(key, USUAL.find((u) => supplierKey(u) === key) ?? c);
  }
  return [...seen.values()].slice(0, max);
}

/** The accounts used lately, newest first, for quick picks. */
export function recentCreditors(debts: Pick<Debt, "creditor" | "created_at">[], max = 8): string[] {
  const seen = new Map<string, string>();
  for (const d of [...debts].sort((a, b) => b.created_at.localeCompare(a.created_at))) if (!seen.has(supplierKey(d.creditor))) seen.set(supplierKey(d.creditor), d.creditor);
  return [...seen.values()].slice(0, max);
}

/** A debt that may be the same paper: same name and same number, or same amount and currency. */
export function lookalike(debts: Debt[], paper: { creditor: string; number: string; amount: number | null; currency: Currency }) {
  const key = supplierKey(paper.creditor);
  return debts.find(
    (d) => supplierKey(d.creditor) === key && ((!!paper.number && d.concept.split(/\s+/).includes(paper.number)) || (d.amount === paper.amount && d.currency === paper.currency)),
  );
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const balanceOf = (d: Pick<Debt, "amount" | "payments">) => r2(d.amount - d.payments.reduce((sum, p) => sum + p.amount, 0));
export const isOverdue = (d: Pick<Debt, "amount" | "payments" | "due">, today: string) => !!d.due && d.due < today && balanceOf(d) > 0;
/** The currency is always written out: here "$" is used for any money, so it says nothing. */
export const currencyName = (currency: Currency) => (currency === "BS" ? "Bs" : currency);
export const money = (n: number, currency: Currency) => `${formatNumber(n)} ${currencyName(currency)}`;

/** "Tasa 4.000": the bigger over the smaller, which is how a rate is said whatever the direction. */
export const rateOf = (a: number, b: number) => (a > 0 && b > 0 ? r2(Math.max(a, b) / Math.min(a, b)) : null);

/** What is still owed, each currency apart: they are never added together. */
export function totalsOf(debts: Debt[]): { currency: Currency; amount: number }[] {
  return CURRENCIES.map((currency) => ({ currency, amount: r2(debts.filter((d) => d.currency === currency).reduce((sum, d) => sum + balanceOf(d), 0)) })).filter((t) => t.amount > 0);
}

/** One entry per person or company, however the name was typed; overdue ones first, then by name. */
export function byCreditor(debts: Debt[], today: string) {
  const groups = new Map<string, Debt[]>();
  for (const d of debts) {
    const key = supplierKey(d.creditor);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups]
    .map(([key, list]) => ({ key, name: list[0].creditor, debts: list, totals: totalsOf(list), overdue: list.some((d) => isOverdue(d, today)) }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.name.localeCompare(b.name));
}

export const dayOf = (d: Pick<Debt, "date" | "created_at">) => d.date || d.created_at.slice(0, 10);

/**
 * One payment to a creditor, handed out to what is owed in that currency, oldest first. `handed` (paid in another
 * currency) is shared in the same proportion, the last one taking the rest. Null when it is more than what is owed.
 */
export function spread(debts: Debt[], currency: Currency, amount: number, handed: number | null) {
  const open = debts.filter((d) => d.currency === currency && balanceOf(d) > 0).sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || a.created_at.localeCompare(b.created_at));
  let left = r2(amount);
  let handedLeft = handed ?? 0;
  const parts: { debt: Debt; amount: number; handed: number | null }[] = [];
  for (const debt of open) {
    if (left <= 0) break;
    const take = Math.min(left, balanceOf(debt));
    left = r2(left - take);
    const share = handed === null ? null : left > 0 ? r2((handed * take) / amount) : r2(handedLeft);
    handedLeft -= share ?? 0;
    parts.push({ debt, amount: take, handed: share });
  }
  return left > 0 ? null : parts;
}

/** An invoice's date as written ("15/12/2026", "2026-12-15", "15-12-26"), or "" when it cannot be told. */
export function paperDay(text: string): string {
  const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const dmy = text.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3], dmy[2], dmy[1]] : ["", "", ""];
  if (y.length !== 4 || +m < 1 || +m > 12 || +d < 1 || +d > new Date(Date.UTC(+y, +m, 0)).getUTCDate()) return "";
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

/** The total of one store's scanned invoice: what the paper says, unless that is one page's subtotal (then the rows' sum). */
export function invoiceTotal(pages: { total_factura: number | null; rows: number }[]) {
  const sum = r2(pages.reduce((s, p) => s + p.rows, 0));
  const written = Math.max(0, ...pages.map((p) => p.total_factura ?? 0));
  const amount = written && (pages.length === 1 || written >= sum * 0.99) ? written : sum;
  // Also when the written one was passed over: several invoices of one supplier look like pages of one.
  return { amount, sum, written, differs: !!written && Math.abs(written - sum) > 0.5 };
}

export type LedgerLine = {
  key: string;
  kind: "debt" | "payment";
  date: string;
  /** When it was written, to order lines of one day. */
  at: string;
  amount: number;
  currency: Currency;
  text: string;
  photo_url?: string;
  /** A debt line: the debt itself. */
  debt?: Debt;
  /** A payment line: what it is made of, one per debt it paid into. */
  parts?: { debt: string; payment: string }[];
};

/** A creditor's account as a notebook page: what was added and what was paid, newest first. One payment is one line. */
export function ledger(debts: Debt[]): LedgerLine[] {
  const lines = new Map<string, LedgerLine>();
  for (const d of debts) {
    lines.set(d.id, { key: d.id, kind: "debt", date: dayOf(d), at: d.created_at, amount: d.amount, currency: d.currency, text: d.concept, photo_url: d.photo_url, debt: d });
    for (const p of d.payments) {
      const key = `${p.at ?? p.id}|${d.currency}`;
      const line = lines.get(key) ?? { key, kind: "payment" as const, date: p.date, at: p.at ?? p.date, amount: 0, currency: d.currency, text: p.note, photo_url: p.photo_url, parts: [] };
      line.amount = r2(line.amount + p.amount);
      line.parts!.push({ debt: d.id, payment: p.id });
      lines.set(key, line);
    }
  }
  // Same day and same moment (a cash purchase): the payment reads above what it paid.
  return [...lines.values()].sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at) || Number(a.kind === "debt") - Number(b.kind === "debt"));
}

/** The name she means among the accounts: the same one however typed, or the only one containing it. */
export function accountNamed(names: string[], text: string): string | undefined {
  const key = supplierKey(text);
  if (!key) return;
  const same = names.find((n) => supplierKey(n) === key);
  if (same) return same;
  const partial = names.filter((n) => `_${supplierKey(n)}_`.includes(`_${key}_`));
  return partial.length === 1 ? partial[0] : undefined;
}
