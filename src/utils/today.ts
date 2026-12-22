import type { BankDiff } from "./reconciliation.utils";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "../types/businessBranch.types";

// What the "Hoy" board says: only things someone has to act on, most urgent first. The same list
// decides whether the morning notification is sent.

export const LATE_ORDER_DAYS = 10;
const STALE_DRAFT_DAYS = 3;
const DIFFERENCES_DAYS = 7;

export type TodayItem = {
  id: string;
  area: "cuadres" | "pedidos" | "nomina";
  tone: "danger" | "warning" | "default";
  title: string;
  detail: string;
  /** Absolute path in the app. */
  href: string;
  /** The registers behind a cash line, for its dropdown. */
  shifts?: DayShiftSummary[];
};

export type DayShiftSummary = {
  id: string;
  cashier: string;
  /** First name and first last name, for one-line mentions. */
  short?: string;
  /** "2:25 pm" in Caracas; null while the shift has no such time. */
  opened: string | null;
  closed: string | null;
  /** Cash counted plus expenses and what ADN says (COP); null until checked. */
  counted: number | null;
  system: number | null;
  /** Pesos of bolívares cash ADN registered (a cashier mistake), already inside `system`. */
  bs_cop: number;
  /** Card terminal / mobile payment mismatches (Bs). */
  bank: BankDiff[];
  /** The register had several shifts that day: the punto batch is for all of them (utils/reconciliation.utils dayPunto). */
  punto_day?: { shifts: number; own: number; adn: number; diff: number } | null;
  branch: BusinessBranch;
  checkout_number: number;
  status: string;
  /** Only meaningful once checked. */
  diff: number | null;
  balanced: boolean | null;
};

export type OrderSummaryForToday = {
  id: string;
  ref: string;
  supplier: string;
  status: string;
  sent_at?: string | null;
  received_at?: string | null;
  rectified_at?: string | null;
  updated_at: string;
  diff_count?: number;
};

/** What the morning job counted for one store: products worth ordering and how many are out of stock. */
export type RestockNotice = { at: string; total: number; out: number; top?: { name: string; total: number }[] };
const RESTOCK_FRESH_HOURS = 36;

export const signedCop = (n: number) => `${n < 0 ? "-" : "+"}$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Math.abs(n))}`;
export const signedBs = (n: number) => `${n < 0 ? "-" : "+"}Bs ${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(Math.abs(n))}`;
export type BankCross = { punto: DayShiftSummary; movil: DayShiftSummary; a: number; b: number; gap: number };
const bankDiff = (s: DayShiftSummary, label: string) => s.bank.find((x) => x.label === label)?.diff ?? 0;

/**
 * A punto mismatch and a pago móvil mismatch of one store that cancel each other (opposite signs, within
 * 2%): most likely one payment rung under the wrong method, maybe on another register. Only a possibility.
 */
export function bankCrosses(shifts: DayShiftSummary[]): BankCross[] {
  const used = new Set<string>();
  return shifts.flatMap((p) => {
    const a = bankDiff(p, "Punto");
    if (!a) return [];
    const m = shifts.find((s) => {
      const b = bankDiff(s, "Pago móvil");
      return !used.has(s.id) && s.branch === p.branch && b * a < 0 && Math.abs(a + b) <= 0.02 * Math.max(Math.abs(a), Math.abs(b));
    });
    if (!m) return [];
    used.add(m.id);
    const b = bankDiff(m, "Pago móvil");
    return [{ punto: p, movil: m, a, b, gap: a + b }];
  });
}

const who = (s: DayShiftSummary) => `caja ${s.checkout_number}, ${s.short ?? s.cashier.split(" ")[0]}`;
export const crossText = (c: BankCross) =>
  `Posible cruce: punto ${signedBs(c.a)} (${who(c.punto)}) y pago móvil ${signedBs(c.b)} (${who(c.movil)}) casi se anulan; diferencia Bs ${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(Math.abs(c.gap))}. Puede ser un pago cobrado con el método equivocado.`;

const daysSince = (iso: string | null | undefined, now: number) => (iso ? Math.floor((now - Date.parse(iso)) / 864e5) : 0);
const label = (o: OrderSummaryForToday) => (o.ref ? `#${o.ref}` : o.supplier || "sin proveedor");
const names = (orders: OrderSummaryForToday[]) => orders.slice(0, 3).map(label).join(", ") + (orders.length > 3 ? "…" : "");
const n = (v: number) => new Intl.NumberFormat("es-CO").format(v);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function todayItems(shifts: DayShiftSummary[], orders: OrderSummaryForToday[], branch: BusinessBranch, now: number, restock: Partial<Record<BusinessBranch, RestockNotice>> = {}): TodayItem[] {
  const items: TodayItem[] = [];
  // Yesterday in Caracas (UTC-4, no daylight saving).
  const day = new Date(now - 864e5 - 4 * 36e5).toISOString().slice(0, 10);

  for (const b of BUSINESS_BRANCHES) {
    const mine = shifts.filter((s) => s.branch === b);
    const off = mine.filter((s) => s.balanced === false || s.bank.length > 0);
    const open = mine.filter((s) => s.status !== "CHECKED");
    const href = `/${b}/dashboard/cuadre-de-cajas/diario?date=${day}`;
    const title = BUSINESS_BRANCH_MAP[b].title;
    if (off.length) {
      items.push({
        id: `diff:${b}`,
        area: "cuadres",
        tone: "danger",
        title: `${title}: ${plural(off.length, "caja descuadrada", "cajas descuadradas")} ayer`,
        detail: off
          .map((s) => {
            const what = [
              ...(s.balanced === false ? [`efectivo ${signedCop(s.diff ?? 0)}`] : []),
              ...s.bank.map((x) => `${x.label.toLowerCase()} ${signedBs(x.diff)}`),
            ];
            return `Caja ${s.checkout_number} (${s.short ?? s.cashier.split(" ")[0]}): ${what.join(", ")}`;
          })
          .concat(bankCrosses(off).map(crossText))
          .join(" · "),
        href,
        shifts: off,
      });
    }
    if (open.length) {
      items.push({
        id: `open:${b}`,
        area: "cuadres",
        tone: "warning",
        title: `${title}: ${plural(open.length, "turno de ayer sin revisar", "turnos de ayer sin revisar")}`,
        detail: open.map((s) => `Caja ${s.checkout_number} (${s.short ?? s.cashier.split(" ")[0]})`).join(" · "),
        href,
        shifts: open,
      });
    }
  }

  const order = (id: string, tone: TodayItem["tone"], title: string, found: OrderSummaryForToday[]) => {
    if (!found.length) return;
    const href = found.length === 1 ? `/${branch}/dashboard/pedidos/${found[0].id}` : `/${branch}/dashboard/pedidos`;
    items.push({ id, area: "pedidos", tone, title, detail: names(found), href });
  };

  const differences = orders.filter((o) => (o.status === "RECTIFIED" || o.status === "LOADED") && !!o.diff_count && daysSince(o.rectified_at, now) <= DIFFERENCES_DAYS);
  order("differences", "danger", `${plural(differences.length, "pedido llegó", "pedidos llegaron")} con diferencias`, differences);
  const arrived = orders.filter((o) => o.status === "COUNTED");
  order("rectify", "warning", `${plural(arrived.length, "pedido", "pedidos")} por rectificar`, arrived);
  const late = orders.filter((o) => o.status === "SENT" && daysSince(o.sent_at, now) >= LATE_ORDER_DAYS);
  order("late", "warning", `${plural(late.length, "pedido lleva", "pedidos llevan")} más de ${LATE_ORDER_DAYS} días sin llegar`, late);
  const drafts = orders.filter((o) => o.status === "DRAFT" && daysSince(o.updated_at, now) >= STALE_DRAFT_DAYS);
  order("drafts", "default", `${plural(drafts.length, "borrador", "borradores")} sin enviar`, drafts);

  for (const b of BUSINESS_BRANCHES) {
    const r = restock[b];
    if (!r || !r.total || now - Date.parse(r.at) > RESTOCK_FRESH_HOURS * 36e5) continue;
    const time = new Date(r.at).toLocaleTimeString("en-US", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit" }).toLowerCase();
    items.push({
      id: `restock:${b}`,
      area: "pedidos",
      tone: "warning",
      title: `${BUSINESS_BRANCH_MAP[b].title}: ${n(r.total)} por pedir${r.out ? ` (${n(r.out)} ${r.out === 1 ? "agotado" : "agotados"})` : ""}`,
      detail: [r.top?.length ? `Primero: ${r.top.map((g) => `${g.name} ${n(g.total)}`).join(", ")}` : "", `Contado a las ${time}`].filter(Boolean).join("\n"),
      href: `/${b}/dashboard/por-pedir`,
    });
  }

  const weight = { danger: 0, warning: 1, default: 2 };
  return items.sort((a, b) => weight[a.tone] - weight[b.tone]);
}

/** The morning notification: one line per mismatched register or other urgent thing. */
export function noticeOf(items: TodayItem[], max = 5): { title: string; body: string } {
  const lines = items
    .filter((i) => i.tone !== "default")
    .flatMap((i) => (i.id.startsWith("diff:") ? i.detail.split(" · ").map((l) => `${i.title.split(":")[0]}: ${l.replace("):", ")")}`) : [i.title]));
  const extra = lines.length - max;
  return {
    title: `Toodles: ${lines.length} ${lines.length === 1 ? "pendiente" : "pendientes"}`,
    body: [...lines.slice(0, max), ...(extra > 0 ? [`y ${extra} más`] : [])].join("\n"),
  };
}
