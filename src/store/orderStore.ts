import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import { memoryOf, useMemoryStore } from "./memoryStore";
import { applyMemoryDefaults, buildDraftIndex, clearProductQty, DEFAULT_UNIT, setProductQty, setProductQtys } from "@/utils/orders.utils";
import { OrderLine, OrderStatus, PurchaseOrder, PurchaseOrderSummary } from "@/validations/purchase-order.validations";
import { create } from "zustand";

// The one order being worked on, shared by the inventory page (quick add) and
// the editor. Edits apply locally at once and are saved ~0.7 s after the last
// one. ponytail: single editor, last write wins; no realtime sync.

const ACTIVE_KEY = "activeOrderId";
const UNIT_KEY = "orderLastUnit";
const SAVE_DELAY_MS = 700;

export type SaveState = "idle" | "saving" | "saved" | "error";
export type ProductRef = { branch: BusinessBranch; code: string; name: string; group: string };

interface OrderState {
  order: PurchaseOrder | null;
  loading: boolean;
  loadError: string | null;
  save: SaveState;
  /** Other drafts (for the switcher) and which products they already hold. */
  drafts: PurchaseOrderSummary[];
  draftIndex: Record<string, string[]>;
  loadDrafts: () => Promise<void>;
  /** A brand-new draft becomes the active one. */
  startNew: () => Promise<void>;
  open: (id: string) => Promise<void>;
  /** Re-opens the draft she was working on (inventory page). */
  restoreActive: () => Promise<void>;
  setProductQty: (p: ProductRef, qty: number, unit?: string) => Promise<void>;
  /** The same product for one or both branches in one go (null clears that branch). */
  setProductQtys: (entries: { p: ProductRef; qty: number | null }[], unit?: string) => Promise<void>;
  /** Many products at once (bulk order); returns the lines as they were, to undo. */
  setManyQtys: (items: { p: ProductRef; qty: number | null }[][], unit: string, cost: number | null) => Promise<OrderLine[]>;
  clearProductQty: (branch: BusinessBranch, code: string) => void;
  addFreeLine: () => void;
  patchLine: (id: string, patch: Partial<OrderLine>) => void;
  setLines: (lines: OrderLine[]) => void;
  removeLine: (id: string) => void;
  patchOrder: (patch: Partial<Pick<PurchaseOrder, "ref" | "supplier" | "received_by" | "rectified_by" | "reviewed" | "adn_done" | "adn_undone" | "arrival" | "usd_rate" | "resolved" | "from_invoice">>, immediate?: boolean) => void;
  /** Picks up what the warehouse did meanwhile (arrival, counts, photos, stages) without touching the admin's own edits. */
  refresh: () => Promise<void>;
  setStatus: (status: OrderStatus) => void;
  /** Saves pending edits now (e.g. when leaving the page). */
  flush: () => Promise<void>;
  /** Forget the active order (after deleting it, or leaving it). */
  close: () => void;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let inflight = false;
let dirty = false;
let creating: Promise<PurchaseOrder> | null = null;

export const lastUnit = () => (typeof localStorage !== "undefined" && localStorage.getItem(UNIT_KEY)) || DEFAULT_UNIT;

export const useOrderStore = create<OrderState>((set, get) => {
  async function flush() {
    clearTimeout(timer);
    const order = get().order;
    if (!order) return;
    if (inflight) {
      dirty = true;
      return;
    }
    inflight = true;
    set({ save: "saving" });
    try {
      const { ref, supplier, status, lines, received_by, rectified_by, reviewed, adn_done, adn_undone, arrival, usd_rate, resolved, from_invoice } = order;
      const res = await authFetch(`/api/orders/${order.id}`, { method: "PUT", body: JSON.stringify({ ref, supplier, status, lines, received_by, rectified_by, reviewed, adn_done, adn_undone, arrival, usd_rate, resolved, from_invoice }) });
      set({ save: res.ok ? "saved" : "error" });
      if (res.ok) {
        // The server derives the status from what each store did: adopt it.
        const out = await res.json().catch(() => null);
        const now = get().order;
        if (out?.status && now?.id === order.id) set({ order: { ...now, status: out.status, stages: out.stages } });
      }
    } catch {
      set({ save: "error" });
    }
    inflight = false;
    if (dirty) {
      dirty = false;
      flush();
    }
  }

  const edit = (change: (o: PurchaseOrder) => Partial<PurchaseOrder>, immediate = false) => {
    const order = get().order;
    if (!order) return;
    set({ order: { ...order, ...change(order) }, save: "saving" });
    clearTimeout(timer);
    if (immediate) flush();
    else timer = setTimeout(flush, SAVE_DELAY_MS);
  };

  const remember = (order: PurchaseOrder) => {
    set({ order, loading: false, loadError: null, save: "idle" });
    localStorage.setItem(ACTIVE_KEY, order.id);
  };

  // A draft is created the first time something is added: no form to fill first.
  async function ensureDraft(): Promise<PurchaseOrder> {
    const current = get().order;
    if (current?.status === "DRAFT") return current;
    creating ??= authFetch("/api/orders", { method: "POST" })
      .then((r) => r.json())
      .then((data) => {
        if (!data.success) throw new Error(data.message);
        remember(data.order);
        return data.order as PurchaseOrder;
      })
      .finally(() => (creating = null));
    return creating;
  }

  return {
    order: null,
    loading: false,
    loadError: null,
    save: "idle",
    drafts: [],
    draftIndex: {},

    async loadDrafts() {
      try {
        const data = await authFetch("/api/orders").then((r) => r.json());
        if (!data.success) return;
        const drafts = (data.orders as PurchaseOrderSummary[]).filter((o) => o.status === "DRAFT");
        set({ drafts, draftIndex: buildDraftIndex(drafts, get().order?.id) });
      } catch {
        // The switcher just keeps its last list.
      }
    },

    async startNew() {
      await flush();
      const data = await authFetch("/api/orders", { method: "POST" }).then((r) => r.json());
      if (!data.success) throw new Error(data.message);
      remember(data.order);
      await get().loadDrafts();
    },

    async open(id) {
      if (get().order?.id === id) return;
      await flush();
      set({ order: null, loading: true, loadError: null });
      try {
        const res = await authFetch(`/api/orders/${id}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message ?? "No se pudo cargar el pedido");
        remember(data.order);
        set({ draftIndex: buildDraftIndex(get().drafts, id) });
      } catch (error) {
        set({ loading: false, loadError: error instanceof Error ? error.message : "Error de red" });
      }
    },

    async restoreActive() {
      const id = localStorage.getItem(ACTIVE_KEY);
      if (!id || get().order || get().loading) return;
      await get().open(id);
      // Only drafts stay "active"; a sent order is edited from its own page.
      if (get().order && get().order!.status !== "DRAFT") set({ order: null });
      if (get().loadError) {
        localStorage.removeItem(ACTIVE_KEY);
        set({ loadError: null });
      }
    },

    async setProductQty(p, qty, unit) {
      await ensureDraft();
      if (unit) localStorage.setItem(UNIT_KEY, unit);
      edit((o) => {
        const exists = o.lines.some((l) => l.links[p.branch]?.code === p.code);
        // A new line starts in the unit she used last; an existing one keeps its own.
        const u = unit ?? (exists ? undefined : lastUnit());
        const lines = setProductQty(o.lines, p, qty, u, () => crypto.randomUUID());
        return { lines: applyMemoryDefaults(o.lines, lines, memoryOf, unit !== undefined) };
      });
    },

    async setProductQtys(entries, unit) {
      await ensureDraft();
      if (unit) localStorage.setItem(UNIT_KEY, unit);
      edit((o) => {
        const exists = o.lines.some((l) => entries.some(({ p }) => l.links[p.branch]?.code === p.code));
        const lines = setProductQtys(o.lines, entries, unit ?? (exists ? undefined : lastUnit()), () => crypto.randomUUID());
        return { lines: applyMemoryDefaults(o.lines, lines, memoryOf, unit !== undefined) };
      });
    },

    async setManyQtys(items, unit, cost) {
      await ensureDraft();
      localStorage.setItem(UNIT_KEY, unit);
      const before = get().order!.lines;
      edit((o) => {
        let lines = o.lines;
        for (const entries of items) {
          lines = applyMemoryDefaults(lines, setProductQtys(lines, entries, unit, () => crypto.randomUUID()), memoryOf, true);
          if (cost != null) {
            const { p } = entries[0];
            lines = lines.map((l) => (l.links[p.branch]?.code === p.code ? { ...l, cost } : l));
          }
        }
        return { lines };
      });
      return before;
    },

    clearProductQty: (branch, code) => edit((o) => ({ lines: clearProductQty(o.lines, branch, code) })),

    addFreeLine: () =>
      edit((o) => ({
        lines: [
          ...o.lines,
          { id: crypto.randomUUID(), description: "", group: "Otros", links: {}, qty: {}, unit: lastUnit(), note: "" },
        ],
      })),

    patchLine: (id, patch) => edit((o) => ({ lines: o.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),

    setLines: (lines) => edit(() => ({ lines })),

    removeLine: (id) => edit((o) => ({ lines: o.lines.filter((l) => l.id !== id) })),

    patchOrder: (patch, immediate) => edit(() => patch, immediate),

    async refresh() {
      const cur = get().order;
      if (!cur || cur.status === "DRAFT" || inflight || dirty || get().save === "saving") return;
      try {
        const data = await authFetch(`/api/orders/${cur.id}`).then((r) => r.json());
        if (!data.success) return;
        const server: PurchaseOrder = data.order;
        const now = get().order;
        if (!now || now.id !== cur.id || inflight || dirty || get().save === "saving") return;
        const theirs = new Map(server.lines.map((l) => [l.id, l]));
        set({
          order: {
            ...now,
            status: server.status,
            stages: server.stages,
            arrival: server.arrival,
            reception: server.reception,
            // Found products come and go from the store: new ones join, ones the employee took back leave.
            lines: [
              ...now.lines
                .filter((l) => theirs.has(l.id) || !Object.values(l.found ?? {}).some(Boolean))
                .map((l) => {
                  const p = theirs.get(l.id);
                  return p ? { ...l, counted: p.counted, photo: p.photo, photo_at: p.photo_at, recount: p.recount, merged: p.merged } : l;
                }),
              ...server.lines.filter((p) => Object.values(p.found ?? {}).some(Boolean) && !now.lines.some((l) => l.id === p.id) && !now.resolved?.includes(p.id)),
            ],
          },
        });
      } catch {
        // The next refresh tries again.
      }
    },

    setStatus(status) {
      edit(() => ({ status }), true);
      // The server writes what this order taught us when it is sent: pick that up shortly after.
      if (status === "SENT") useMemoryStore.getState().refreshSoon();
    },

    flush,

    close() {
      clearTimeout(timer);
      localStorage.removeItem(ACTIVE_KEY);
      set({ order: null, save: "idle" });
    },
  };
});
