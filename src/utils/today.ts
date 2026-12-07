import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "../types/businessBranch.types";

// What the "Hoy" board says: only things someone has to act on, most urgent first. The same list
// decides whether the morning notification is sent.

export const LATE_ORDER_DAYS = 10;
const STALE_DRAFT_DAYS = 3;
const DIFFERENCES_DAYS = 7;

export type TodayItem = {
  id: string;
  area: "cuadres" | "pedidos";
  tone: "danger" | "warning" | "default";
  title: string;
  detail: string;
  /** Absolute path in the app. */
  href: string;
};

export type DayShiftSummary = {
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

const money = (n: number) => `${n < 0 ? "-" : "+"}$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Math.abs(n))}`;
const daysSince = (iso: string | null | undefined, now: number) => (iso ? Math.floor((now - Date.parse(iso)) / 864e5) : 0);
const label = (o: OrderSummaryForToday) => (o.ref ? `#${o.ref}` : o.supplier || "sin proveedor");
const names = (orders: OrderSummaryForToday[]) => orders.slice(0, 3).map(label).join(", ") + (orders.length > 3 ? "…" : "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function todayItems(shifts: DayShiftSummary[], orders: OrderSummaryForToday[], branch: BusinessBranch, now: number): TodayItem[] {
  const items: TodayItem[] = [];

  for (const b of BUSINESS_BRANCHES) {
    const mine = shifts.filter((s) => s.branch === b);
    const off = mine.filter((s) => s.balanced === false);
    const open = mine.filter((s) => s.status !== "CHECKED");
    const href = `/${b}/dashboard/cuadre-de-cajas/diario`;
    const title = BUSINESS_BRANCH_MAP[b].title;
    if (off.length) {
      items.push({
        id: `diff:${b}`,
        area: "cuadres",
        tone: "danger",
        title: `${title}: ${plural(off.length, "caja descuadrada", "cajas descuadradas")} ayer`,
        detail: off.map((s) => `Caja ${s.checkout_number}: ${money(s.diff ?? 0)}`).join(" · "),
        href,
      });
    }
    if (open.length) {
      items.push({
        id: `open:${b}`,
        area: "cuadres",
        tone: "warning",
        title: `${title}: ${plural(open.length, "turno de ayer sin revisar", "turnos de ayer sin revisar")}`,
        detail: `Caja ${open.map((s) => s.checkout_number).join(", ")}`,
        href,
      });
    }
  }

  const order = (id: string, tone: TodayItem["tone"], title: string, found: OrderSummaryForToday[]) => {
    if (!found.length) return;
    const href = found.length === 1 ? `/${branch}/dashboard/pedidos/${found[0].id}` : `/${branch}/dashboard/pedidos`;
    items.push({ id, area: "pedidos", tone, title, detail: names(found), href });
  };

  const differences = orders.filter((o) => o.status === "RECTIFIED" && !!o.diff_count && daysSince(o.rectified_at, now) <= DIFFERENCES_DAYS);
  order("differences", "danger", `${plural(differences.length, "pedido llegó", "pedidos llegaron")} con diferencias`, differences);
  const arrived = orders.filter((o) => o.status === "RECEIVED");
  order("rectify", "warning", `${plural(arrived.length, "pedido", "pedidos")} por rectificar`, arrived);
  const late = orders.filter((o) => o.status === "SENT" && daysSince(o.sent_at, now) >= LATE_ORDER_DAYS);
  order("late", "warning", `${plural(late.length, "pedido lleva", "pedidos llevan")} más de ${LATE_ORDER_DAYS} días sin llegar`, late);
  const drafts = orders.filter((o) => o.status === "DRAFT" && daysSince(o.updated_at, now) >= STALE_DRAFT_DAYS);
  order("drafts", "default", `${plural(drafts.length, "borrador", "borradores")} sin enviar`, drafts);

  const weight = { danger: 0, warning: 1, default: 2 };
  return items.sort((a, b) => weight[a.tone] - weight[b.tone]);
}
