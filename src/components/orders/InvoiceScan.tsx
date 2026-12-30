"use client";

import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import CostClash from "@/components/orders/CostClash";
import { CodeSheet } from "@/components/orders/LineData";
import ProductOptions from "@/components/orders/ProductOptions";
import Photo from "@/components/reception/Photo";
import useInventory from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { DEFAULT_RATE } from "@/utils/invoice-import";
import { conflictOf, invoiced, linePieces, rowPieces, sayQty, searchWords, type Conflict, type InvoiceRow, type ScannedPage } from "@/utils/invoice-match";
import { filterInventory } from "@/utils/inventory.utils";
import { canonicalUnit, cleanName } from "@/utils/orders.utils";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Autocomplete, AutocompleteItem, Button, Input, Modal, ModalContent, Progress, Tab, Tabs } from "@heroui/react";
import { IconCamera, IconCheck, IconChevronDown, IconFileText, IconPlus, IconScan, IconUpload, IconX } from "@tabler/icons-react";
import { motion, useReducedMotion } from "framer-motion";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const NONE = "none";

/** A phone photo is several MB: the model reads it just as well at 2000 px, and it travels. */
async function asData(file: File): Promise<string> {
  if (file.type === "application/pdf") {
    return new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.onerror = fail;
      reader.readAsDataURL(file);
    });
  }
  const image = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(image.width * k), height: Math.round(image.height * k) });
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}

const TONE = { known: "bg-success/10", suggested: "bg-warning/10", none: "bg-light/5" } as const;

/** Orders whose read rows are being turned into cards right now. */
const converting = new Set<string>();

/** Readings under way, by order and store: changing tab or leaving the screen does not stop them. */
const running = new Map<string, Promise<void>>();

/** What the wait is spent on (a reading takes some seconds); shown in turn so the screen is visibly working. */
const STEPS = ["Subiendo la foto…", "Leyendo las filas…", "Buscando cada producto en el pedido…", "Ya casi…"];

/** Pages already read of each reading under way. */
const progress = new Map<string, { done: number; total: number }>();

function Reading({ pages, id }: { pages: { url: string }[]; id: string }) {
  const still = useReducedMotion();
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTicks((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  const step = Math.min(Math.floor(ticks / 7), STEPS.length - 1);
  const at = progress.get(id);
  const counted = at && at.total > 1 ? (at.done < at.total ? `${at.done} de ${at.total} páginas leídas` : "Buscando cada producto…") : null;
  return (
    <div className="flex flex-col items-center gap-3 py-2" role="status">
      <div className="relative h-40 w-28 overflow-hidden rounded-2xl bg-light/10">
        {pages[0]?.url ? (
          <Photo src={pages[0].url} className="size-full opacity-70" />
        ) : (
          <IconFileText size={40} className="absolute inset-0 m-auto text-soft-light" />
        )}
        {!still && <motion.span className="absolute inset-x-0 h-1 bg-success shadow-[0_0_16px_4px] shadow-success/60" animate={{ top: ["0%", "97%", "0%"] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} />}
      </div>
      <p className="text-base">{counted ?? STEPS[step]}</p>
      <Progress isIndeterminate size="sm" color="success" aria-label="Leyendo la factura" className="max-w-56" />
      <p className="text-center text-xs text-soft-light">Puedes cerrar: la lectura no se pierde.</p>
    </div>
  );
}

/** Photo or PDF of the invoice, one or more pages, seen before spending a reading on them. */
export function PickPages({ onRead }: { onRead: (files: File[]) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState<{ file: File; url: string }[]>([]);

  const addPages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setPages((all) => [...all, ...files.map((file) => ({ file, url: file.type === "application/pdf" ? "" : URL.createObjectURL(file) }))]);
  };
  const drop = (url: string, file: File) => {
    if (url) URL.revokeObjectURL(url);
    setPages((all) => all.filter((p) => p.file !== file));
  };

  return (
    <>
      {/* The phone's own camera: autofocus, flash and full resolution, which small print needs. */}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={addPages} />
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={addPages} />
                <p className="pr-8 text-base">Factura del proveedor</p>
                {pages.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {pages.map((p, i) => (
                      <div key={p.url || `${p.file.name}-${i}`} className="relative shrink-0">
                        {p.url ? (
                          <Photo src={p.url} alt={`Página ${i + 1}`} className="h-28 w-20 rounded-xl" />
                        ) : (
                          <span className="flex h-28 w-20 items-center justify-center rounded-xl bg-light/10 text-xs">PDF</span>
                        )}
                        <Button isIconOnly size="sm" radius="full" aria-label={`Quitar la página ${i + 1}`} className="absolute right-1 top-1 size-6 min-w-6 bg-background/80" onPress={() => drop(p.url, p.file)}>
                          <IconX size={14} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <Button variant="flat" className="h-12 shrink-0" startContent={<IconCamera size={20} />} onPress={() => camera.current?.click()}>
                  {pages.length ? "Otra página" : "Tomar foto"}
                </Button>
                <Button variant="flat" className="h-12 shrink-0" startContent={<IconUpload size={20} />} onPress={() => input.current?.click()}>
                  Subir foto o PDF
                </Button>
                {pages.length > 0 && (
                  <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} onPress={() => onRead(pages.map((p) => p.file))}>
                    {pages.length === 1 ? "Leer factura" : `Leer las ${pages.length} páginas`}
                  </Button>
                )}
    </>
  );
}

/** Pages chosen in the order list, waiting for the order's screen to read them; keyed `order:store`. */
export const handoff = new Map<string, File[]>();

/**
 * «Escanear factura»: photo or PDF, then one card per invoice row to say which order line it is, then only the
 * disagreements (quantity, cost) with the invoice chosen. What she confirms is remembered for that supplier.
 */
export default function InvoiceScan({ order, branch: b, label = "Escanear factura", compact = false }: { order: PurchaseOrder; branch: BusinessBranch; label?: string; /** Only an icon, for a header. */ compact?: boolean }) {
  /** The pages being read, to show while it works. */
  const [pages, setPages] = useState<{ url: string }[]>([]);
  const [open, setOpen] = useState(false);
  const key = `${order.id}:${b}`;
  const [reading, setReading] = useState(() => running.has(key));
  const [review, setReview] = useState(false);
  const [rows, setRows] = useState<InvoiceRow[] | null>(null);
  const [currency, setCurrency] = useState("USD");
  const [pieces, setPieces] = useState<Record<string, number>>({});
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [done, setDone] = useState<ScannedPage[]>([]);
  const [look, setLook] = useState(false);
  const [asking, setAsking] = useState(true);
  const [supplier, setSupplier] = useState("");
  /** Conflicts where she keeps her own figure, as `${line}:qty` / `${line}:cost`. */
  const [keep, setKeep] = useState<Set<string>>(new Set());

  const onOrder = order.lines.filter((l) => (l.qty[b] ?? 0) > 0 && !l.found?.[b]);
  // Lines this invoice adds to the store: new products, or ones only the other store had. They join the order when she confirms.
  const [extras, setExtras] = useState<OrderLine[]>([]);
  const [adding, setAdding] = useState<InvoiceRow | null>(null);
  const elsewhere = order.lines.filter((l) => !(l.qty[b]! > 0) && l.links[b] && !l.found?.[b] && !extras.some((e) => e.id === l.id));
  const lines = [...onOrder, ...elsewhere, ...extras];
  const isNew = (id: string) => !onOrder.some((l) => l.id === id);
  /** The line this store gets for a product: the one already there, the other store's (`join`), or a new one. */
  const lineFor = (row: InvoiceRow, product: { code: string; name: string }, fresh: boolean, all: OrderLine[], join?: OrderLine): { id: string; made?: OrderLine } => {
    const same = all.find((l) => l.links[b]?.code === product.code);
    if (same) return { id: same.id };
    const unit = canonicalUnit(row.unidad) || "und";
    const base: OrderLine = join ?? { id: crypto.randomUUID(), description: product.name, group: "", links: {}, qty: {}, unit, pieces_per_unit: row.piezas, note: "" };
    const made = { ...base, links: { ...base.links, [b]: product }, is_new: { ...base.is_new, [b]: fresh }, qty: { ...base.qty, [b]: 1 } };
    return { id: made.id, made };
  };
  const add = (row: InvoiceRow, code: string, name: string, fresh: boolean, price?: number) => {
    // `join`: memory knows which line it is, but not this store's code yet.
    const join = order.lines.find((l) => l.id === row.join && !l.links[b]);
    const { id, made } = lineFor(row, { code, name }, fresh, lines, join);
    if (made) setExtras((all) => [...all, price ? { ...made, price } : made]);
    change(row, { line: id, how: null });
  };
  /** The rows that are none of the lines join the order without a product: she gives it to each one later. */
  const addRest = () => {
    const made: OrderLine[] = [];
    const next = (rows ?? []).map((r) => {
      if (r.line) return r;
      const line: OrderLine = { id: crypto.randomUUID(), description: r.descripcion, group: "", links: {}, qty: { [b]: 1 }, unit: canonicalUnit(r.unidad) || "und", pieces_per_unit: r.piezas, note: "" };
      made.push(line);
      return { ...r, line: line.id, how: null };
    });
    setExtras((all) => [...all, ...made]);
    setRows(next);
  };
  /** Rows as they arrive: what memory knows gets its line by itself. */
  const placed = (read: InvoiceRow[]) => {
    const now = useOrderStore.getState().order?.lines ?? order.lines;
    const made: OrderLine[] = [];
    const out = read.map((r) => {
      const known = now.find((l) => l.id === r.line);
      if (known?.links[b]) return r;
      if (!r.product) return known ? { ...r, line: null, how: null, join: known.id } : r;
      const next = lineFor(r, r.product, false, [...now, ...made], known);
      if (next.made) made.push(next.made);
      return { ...r, line: next.id };
    });
    setExtras(made);
    return out;
  };
  // Many of our products differ only in price, so they are offered by their name in ADN, which ends in its price code (P4 = $4.000).
  const { snapshot } = useInventory(b);
  const inAdn = new Map((snapshot?.products ?? []).map((p) => [p.code, p.name]));
  const options = [
    { id: NONE, name: onOrder.length ? "No está en el pedido" : "Sin producto" },
    ...lines.map((l) => ({ id: l.id, name: (l.links[b] && inAdn.get(l.links[b]!.code)) || l.links[b]?.name || l.description })),
  ];
  const inPesos = /^(cop|peso)/i.test(currency);
  // This order's rate; on an order without one, the last used on this phone.
  const [rate, setRate] = useState(() => String(order.usd_rate || Number(localStorage.getItem("usd_cop_rate")) || DEFAULT_RATE));
  const usdRate = Number(rate) > 0 ? Number(rate) : DEFAULT_RATE;
  const pesos = inPesos ? 1 : usdRate;

  const toCards = async (read: InvoiceRow[], moneda: string, from: string, numero: string) => {
    const store = useOrderStore.getState();
    const current = store.order!;
    const usd = /^usd|dol/i.test(moneda);
    const perDollar = usd ? current.usd_rate || Number(localStorage.getItem("usd_cop_rate")) || DEFAULT_RATE : 1;
    const lines = [...current.lines];
    const added = new Set<number>();
    for (const r of read) {
      if (lines.some((l) => l.source?.[b]?.id === r.id)) continue;
      const cost = r.total !== null ? Math.round((r.total * perDollar) / r.cantidad) : undefined;
      // Memory: the same product twice adds up.
      const same = r.product ? lines.findIndex((l) => l.links[b]?.code === r.product!.code) : -1;
      if (same >= 0 && added.has(same)) {
        lines[same] = { ...lines[same], qty: { ...lines[same].qty, [b]: (lines[same].qty[b] ?? 0) + r.cantidad } };
        continue;
      }
      added.add(lines.length);
      lines.push({
        id: crypto.randomUUID(), description: r.descripcion, group: "", links: r.product ? { [b]: r.product } : {}, qty: { [b]: r.cantidad },
        unit: canonicalUnit(r.unidad) || "und", pieces_per_unit: r.piezas, note: "", cost, ...(r.options && !r.product ? { options: { [b]: r.options }, ambiguous: { [b]: !!r.ambiguous } } : {}), ...(r.search && !r.product ? { search: { [b]: r.search } } : {}), ...(r.stated ? { cost_doubt: { [b]: Math.round(r.stated * perDollar) } } : {}), source: { [b]: { invoice: r.invoice, id: r.id } },
      });
    }
    if (usd) store.patchOrder({ usd_rate: perDollar });
    if (!current.supplier && from) store.patchOrder({ supplier: from });
    if (!current.ref && numero && numero !== "null") store.patchOrder({ ref: numero.slice(0, 40) });
    store.setLines(lines);
    await store.flush();
    // Only once the lines are saved does the reading stop waiting.
    if (useOrderStore.getState().save !== "error") await authFetch(`/api/orders/${order.id}/invoice?branch=${b}&used=1`, { method: "DELETE" }).catch(() => {});
    const after = await authFetch(`/api/orders/${order.id}/invoice?branch=${b}`).then((x) => x.json()).catch(() => null);
    if (after?.success) setDone(after.done ?? []);
  };

  // What was read and not confirmed yet lives on the server.
  const fetchPending = async () => {
    const r = await authFetch(`/api/orders/${order.id}/invoice?branch=${b}`).then((x) => x.json()).catch(() => null);
    if (r?.success) setDone(r.done ?? []);
    if (r?.success) setSupplier(r.supplier ?? "");
    if (!r?.success || !r.rows.length) return false;
    // An order born from the invoice: the rows become its lines, to be matched on the order itself.
    const now = useOrderStore.getState().order;
    if (now?.status === "DRAFT" && now.from_invoice) {
      // Two readers of the same pages (the screen came back while reading) must not add them twice.
      if (converting.has(key)) return true;
      converting.add(key);
      await toCards(r.rows, r.currency, r.supplier ?? "", r.numero ?? "").finally(() => converting.delete(key));
      return true;
    }
    setCurrency(r.currency);
    setRows(placed(r.rows));
    return true;
  };
  useEffect(() => {
    let live = true;
    // Chosen in the order list before this order existed: read them now.
    const chosen = handoff.get(key);
    if (chosen) {
      handoff.delete(key);
      setOpen(true);
      read(chosen);
      setAsking(false);
      return;
    }
    (running.get(key) ?? Promise.resolve()).then(async () => {
      if (!live) return;
      await fetchPending();
      setReading(false);
      setAsking(false);
    });
    return () => {
      live = false;
    };
    // Only when this store's section appears.
  }, [key]);

  const read = async (files: File[]) => {
    setPages(files.map((f) => ({ url: f.type === "application/pdf" ? "" : URL.createObjectURL(f) })));
    setReading(true);
    const at = Date.now();
    const count = { done: 0, total: files.length };
    progress.set(key, count);
    const url = `/api/orders/${order.id}/invoice`;
    const job = (async () => {
      // All pages at once.
      await Promise.all(
        files.map(async (file, i) => {
          try {
            const r = await authFetch(url, { method: "POST", body: JSON.stringify({ branch: b, file: await asData(file), at: at + i }) }).then((x) => x.json());
            if (!r.success) throw new Error(r.message);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "No se pudo leer la factura");
          }
          count.done++;
        }),
      );
      // Asking for what was read is what looks for the suggestions, over every page together.
      await authFetch(`${url}?branch=${b}`).catch(() => {});
    })().finally(() => {
      running.delete(key);
      progress.delete(key);
    });
    running.set(key, job);
    await job;
    const got = await fetchPending();
    // Nothing read: the sheet stays for another try.
    if (!got) return setReading(false);
    pages.forEach((p) => p.url && URL.revokeObjectURL(p.url));
    setPages([]);
    // The sheet she was waiting on turns into the review; if she closed it, the button offers it.
    setOpen((was) => {
      if (was) setReview(true);
      return false;
    });
    // In the same step as the sheet goes: the photo buttons never show again in between.
    setReading(false);
  };

  const discard = () => {
    authFetch(`/api/orders/${order.id}/invoice?branch=${b}`, { method: "DELETE" }).catch(() => {});
    setRows(null);
    setReview(false);
    setPieces({});
    setExtras([]);
  };

  const change = (row: InvoiceRow, patch: Partial<InvoiceRow>) => setRows((all) => all!.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));

  /** No order lines to choose among: each row is matched straight against the inventory. */
  const noOrder = !onOrder.length && !elsewhere.length;
  // A row the inventory search answers with exactly one product is offered already chosen, to be checked.
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (!rows || !snapshot) return;
    for (const r of rows) {
      if (r.line || r.options || tried.current.has(r.id)) continue;
      tried.current.add(r.id);
      const q = searchWords(r.descripcion);
      const hits = q ? filterInventory(snapshot.products, { search: q, category: "", maxStock: null }) : [];
      if (hits.length !== 1) continue;
      const { id, made } = lineFor(r, { code: hits[0].code, name: hits[0].name }, false, lines);
      if (made) setExtras((all) => [...all, made]);
      change(r, { line: id, how: "suggested" });
      // One at a time: the next one sees this line.
      break;
    }
  }, [rows, snapshot, extras]);

  // The invoice's figures per order line, with any piece count she typed.
  const perLine = lines.flatMap((l) => {
    const mine = (rows ?? []).filter((r) => r.line === l.id);
    if (!mine.length) return [];
    const line: OrderLine = pieces[l.id] ? { ...l, pieces_per_unit: pieces[l.id] } : l;
    return [{ line, result: invoiced(line, mine, pesos) }];
  });
  const missing = new Map(perLine.flatMap((p) => ("missing" in p.result ? [[p.line.id, p.result.missing] as const] : [])));

  const apply = (all: Conflict[], kept: Set<string>) => {
    const store = useOrderStore.getState();
    const added: OrderLine[] = [];
    // Nothing was ordered from this store: the invoice is the order.
    const invoiceOnly = !!order.from_invoice?.[b] || !onOrder.length;
    for (const c of all) {
      if (isNew(c.line.id)) {
        const before = store.order!.lines.find((l) => l.id === c.line.id);
        const theirs = {
          qty: { ...c.line.qty, [b]: c.qty },
          ...(invoiceOnly ? {} : { ordered: { ...c.line.ordered, [b]: 0 } }),
          // The store counts it like the rest, blind; if it had already finished, only this one opens.
          ...(order.reception?.[b]?.done ? { recount: { ...c.line.recount, [b]: true } } : {}),
        };
        if (before) store.patchLine(c.line.id, { ...theirs, links: c.line.links, is_new: c.line.is_new, cost: c.cost ?? c.line.cost, ...(c.line.pieces_per_unit ? { pieces_per_unit: c.line.pieces_per_unit } : {}) });
        else {
          const row = rows!.find((r) => r.line === c.line.id)!;
          added.push({ ...c.line, ...theirs, cost: c.cost, source: { ...c.line.source, [b]: { invoice: row.invoice, id: row.id } } });
        }
        continue;
      }
      const qty = c.askQty && kept.has(`${c.line.id}:qty`) ? c.ordered : c.qty;
      const cost = c.askCost && kept.has(`${c.line.id}:cost`) ? c.line.cost : (c.cost ?? c.line.cost);
      store.patchLine(c.line.id, {
        // The invoice has it after all.
        ...(c.line.unbilled?.[b] ? { unbilled: { ...c.line.unbilled, [b]: false } } : {}),
        qty: { ...c.line.qty, [b]: qty },
        // What she ordered stays on record when the invoice changes it.
        ordered: { ...c.line.ordered, [b]: invoiceOnly || qty === c.ordered ? undefined : c.ordered },
        cost,
        ...(c.line.pieces_per_unit ? { pieces_per_unit: c.line.pieces_per_unit } : {}),
      });
    }
    if (invoiceOnly && !order.from_invoice?.[b]) store.patchOrder({ from_invoice: { ...order.from_invoice, [b]: true } });
    if (!order.supplier && supplier) store.patchOrder({ supplier });
    if (!inPesos) {
      localStorage.setItem("usd_cop_rate", String(usdRate));
      store.patchOrder({ usd_rate: usdRate });
    }
    if (added.length) store.setLines([...useOrderStore.getState().order!.lines, ...added]);
    // An order started from the invoice is on its way once it has products.
    if (order.status === "DRAFT" && order.from_invoice) store.setStatus("SENT");
    const confirmed = (rows ?? []).flatMap((r) => {
      const link = lines.find((l) => l.id === r.line)?.links[b];
      return link ? [{ invoice: r.invoice, id: r.id, link, piezas: r.piezas }] : [];
    });
    authFetch(`/api/orders/${order.id}/invoice`, { method: "PUT", body: JSON.stringify({ rows: confirmed, currency: inPesos ? "COP" : "USD" }) }).then(fetchPending).catch(() => {});
    setRows(null);
    setReview(false);
    setConflicts(null);
    setKeep(new Set());
    setPieces({});
    setExtras([]);
    toast.success("Factura aplicada");
  };

  const confirm = () => {
    const all = perLine.flatMap((p) => ("missing" in p.result ? [] : [conflictOf(p.line, b, p.result)]));
    if (all.some((c) => !isNew(c.line.id) && (c.askQty || c.askCost))) setConflicts(all);
    else apply(all, new Set());
  };

  const choice = (key: string, invoice: string, mine: string) => (
    <div className="grid grid-cols-2 gap-2">
      {[
        { kept: false, label: "Factura", value: invoice },
        { kept: true, label: "Pedido", value: mine },
      ].map((o) => {
        const on = keep.has(key) === o.kept;
        return (
          <Button key={o.label} variant="flat" aria-pressed={on} className={`h-auto flex-col gap-0 py-2 ${on ? "bg-success/15 text-success" : ""}`}
            onPress={() => setKeep((k) => { const next = new Set(k); if (o.kept) next.add(key); else next.delete(key); return next; })}>
            <span className="text-xs">{o.label}</span>
            <span className="text-lg">{o.value}</span>
          </Button>
        );
      })}
    </div>
  );

  const matched = rows?.filter((r) => r.line).length ?? 0;
  const doubts = rows?.filter((r) => r.stated && r.total !== null).length ?? 0;
  const absent = rows ? onOrder.filter((l) => !rows.some((r) => r.line === l.id)) : [];

  return (
    <>
      {compact ? (
        <Button isIconOnly size="sm" variant="flat" color={done.length ? "success" : "default"} isLoading={reading} aria-label={done.length ? "Ver la factura" : label} onPress={() => (done.length && !reading ? setLook(true) : setOpen(true))}>
          <IconFileText size={18} />
        </Button>
      ) : rows ? (
        <Button variant="flat" color="warning" className="shrink-0" startContent={<IconScan size={18} />} onPress={() => setReview(true)}>
          Seguir con la factura ({rows.length} {rows.length === 1 ? "fila" : "filas"})
        </Button>
      ) : done.length && !reading ? (
        <Button variant="flat" color="success" className="shrink-0" startContent={<IconCheck size={18} />} onPress={() => setLook(true)}>
          Factura leída ({done.length === 1 ? "1 página" : `${done.length} páginas`})
        </Button>
      ) : (
        <Button variant="flat" className="shrink-0" isLoading={asking && !reading} startContent={asking && !reading ? null : <IconScan size={18} />} onPress={() => setOpen(true)}>
          {reading ? "Leyendo la factura…" : label}
        </Button>
      )}

      {look && (
        <Modal isOpen onClose={() => setLook(false)} scrollBehavior="inside" {...SHEET}>
          <ModalContent className="max-h-[90dvh] gap-3 p-4">
            <p className="pr-8 text-base">Factura leída</p>
            <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
              {done.map((page, i) => (
                <div key={page.rows[0]?.id ?? i} className="flex shrink-0 flex-col gap-2">
                  {page.url && (
                    // Opens full size, to read the small print.
                    <a href={page.url} target="_blank" rel="noreferrer" className="block text-xs text-soft-light">
                      {page.pdf ? (
                        <span className="flex h-20 w-full items-center justify-center rounded-xl bg-light/10">Ver PDF</span>
                      ) : (
                        <Photo src={page.url} alt={`Página ${i + 1} de la factura`} fit="object-contain" className="h-56 w-full rounded-xl" />
                      )}
                    </a>
                  )}
                  {/* Closed: the photo is what she came to see, however long the invoice is. */}
                  <details className="group rounded-2xl bg-light/5">
                    <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm [&::-webkit-details-marker]:hidden">
                      <span className="flex-1">
                        Productos ({page.rows.length})
                        {page.rows.some((r) => !r.product) && <span className="text-warning"> · {page.rows.filter((r) => !r.product).length} sin producto</span>}
                      </span>
                      <IconChevronDown size={18} className="shrink-0 text-soft-light transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="flex flex-col gap-2 px-3 pb-3">
                      {page.rows.map((r) => (
                        <div key={r.id} className="rounded-xl bg-light/5 p-3">
                          <p className="text-sm">{r.descripcion}</p>
                          <p className="text-xs text-soft-light">{r.cantidad !== null && sayQty(r.cantidad, r.unidad, r.piezas ?? (r.unidad === "und" ? 1 : null))}</p>
                          <p className={`text-xs ${r.product ? "text-success" : "text-warning"}`}>{r.product || "Sin producto"}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              ))}
            </div>
            <Button variant="flat" className="h-12 shrink-0" startContent={<IconScan size={20} />} onPress={() => { setLook(false); setOpen(true); }}>
              Escanear otra página
            </Button>
          </ModalContent>
        </Modal>
      )}

      {open && (
        <Modal isOpen onClose={() => setOpen(false)} {...SHEET}>
          <ModalContent className="gap-3 p-4">
            {reading ? (
              <Reading pages={pages} id={key} />
            ) : (
              <PickPages onRead={read} />
            )}
          </ModalContent>
        </Modal>
      )}

      {rows && review && !conflicts && (
        <Modal isOpen onClose={() => setReview(false)} scrollBehavior="inside" {...SHEET}>
          <ModalContent className="max-h-[90dvh] gap-3 p-4">
            <p className="pr-8 text-base">¿Qué producto es cada fila?</p>
            {/* The model guesses the currency: she sees it and can change it, since every cost depends on it. */}
            <Tabs fullWidth size="sm" aria-label="Moneda de la factura" selectedKey={inPesos ? "COP" : "USD"} onSelectionChange={(k) => setCurrency(String(k))}>
              <Tab key="COP" title="Factura en pesos" />
              <Tab key="USD" title="En dólares" />
            </Tabs>
            {!inPesos && <Input type="number" inputMode="numeric" size="sm" label="Tasa (pesos por dólar)" className="shrink-0" value={rate} onValueChange={setRate} />}
            <div className="flex justify-center gap-4 text-xs text-soft-light">
              {[
                { dot: "bg-success", label: "Listo" },
                { dot: "bg-warning", label: "Sugerido, revisa" },
                { dot: "bg-light/30", label: "Elige tú" },
              ].map((x) => (
                <span key={x.label} className="flex items-center gap-1">
                  <span className={`size-2 rounded-full ${x.dot}`} />
                  {x.label}
                </span>
              ))}
            </div>
            <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
              {rows.map((r) => {
                const need = r.line ? missing.get(r.line) : undefined;
                const doubt = !!r.stated && r.total !== null;
                return (
                  <div key={r.id} className={`flex shrink-0 flex-col gap-2 rounded-2xl p-3 ${doubt ? "bg-orange-500/10" : TONE[r.line ? (r.how ?? "known") : r.options ? "suggested" : "none"]}`}>
                    <p className="text-sm">{r.descripcion}</p>
                    <p className="text-xs text-soft-light">
                      {sayQty(r.cantidad, r.unidad, rowPieces(r))}
                      {/* One single unit, in pesos: to compare with the price in the name. */}
                      {r.total !== null && ` · costo $${money.format((r.total * pesos) / (r.cantidad * (rowPieces(r) ?? 1)))} /${rowPieces(r) ? "und" : r.unidad}`}
                    </p>
                    {doubt && (
                      <CostClash
                        paper={r.stated! * pesos}
                        fromTotal={(r.total! * pesos) / (r.cantidad * (rowPieces(r) && !Number.isInteger(r.cantidad) ? rowPieces(r)! : 1))}
                        unit={rowPieces(r) && !Number.isInteger(r.cantidad) ? "und" : r.unidad}
                        onPick={(v) => change(r, { total: (v / pesos) * r.cantidad * (rowPieces(r) && !Number.isInteger(r.cantidad) ? rowPieces(r)! : 1), stated: null })}
                      />
                    )}
                    {doubt ? null : noOrder ? (
                      r.line && <p className="rounded-xl bg-light/10 px-3 py-2 text-sm">{options.find((o) => o.id === r.line)?.name} <span className="text-xs text-soft-light">· {lines.find((l) => l.id === r.line)?.links[b]?.code}</span></p>
                    ) : (
                    <Autocomplete aria-label={`Producto del pedido para ${r.descripcion}`} size="sm" isClearable={false} placeholder="Buscar producto" defaultItems={options}
                      selectedKey={r.line ?? NONE} onSelectionChange={(k) => k && change(r, { line: k === NONE ? null : String(k), how: null })}>
                      {(o) => <AutocompleteItem key={o.id}>{o.name}</AutocompleteItem>}
                    </Autocomplete>
                    )}
                    {!doubt && !r.line && r.options && <ProductOptions branch={b} options={r.options} ambiguous={r.ambiguous} onPick={(code, name) => add(r, code, name, false)} />}
                    {!doubt && !r.line && (
                      <Button size="sm" variant="flat" startContent={<IconPlus size={16} />} onPress={() => setAdding(r)}>
                        {noOrder ? "Elegir producto" : "Agregar al pedido"}
                      </Button>
                    )}
                    {!doubt && noOrder && r.line && (
                      <Button size="sm" variant="light" className="self-center" onPress={() => setAdding(r)}>
                        Cambiar producto
                      </Button>
                    )}
                    {r.line && isNew(r.line) && !!onOrder.length && !order.from_invoice?.[b] && <p className="text-xs text-warning">No lo pedimos: entra al pedido al confirmar.</p>}
                    {need && (
                      <Input type="number" inputMode="numeric" size="sm" color="warning"
                        label={need === "row" ? `¿Cuántas unidades trae cada ${r.unidad}?` : "¿Cuántas unidades trae cada una del pedido?"}
                        onValueChange={(v) => {
                          const n = Number(v) > 0 ? Number(v) : null;
                          if (need === "row") change(r, { piezas: n });
                          else setPieces((p) => ({ ...p, [r.line!]: n ?? 0 }));
                        }}
                      />
                    )}
                  </div>
                );
              })}
              {!noOrder && rows.filter((r) => !r.line).length > 1 && (
                <Button variant="flat" className="shrink-0" startContent={<IconPlus size={16} />} onPress={addRest}>
                  Agregar las {rows.filter((r) => !r.line).length} restantes
                </Button>
              )}
              {absent.length > 0 && (
                <div className="shrink-0 rounded-2xl bg-light/5 p-3 text-xs text-soft-light">
                  <p className="text-sm">Pedidos que no salen en la factura ({absent.length})</p>
                  <ul className="mt-1">
                    {absent.map((l) => (
                      <li key={l.id}>{cleanName(l.description)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} isDisabled={!matched || missing.size > 0 || doubts > 0} onPress={confirm}>
              {doubts > 0 ? `Falta revisar ${doubts} ${doubts === 1 ? "costo" : "costos"}` : `${noOrder ? "Crear pedido con" : "Confirmar"} ${matched} de ${rows.length}`}
            </Button>
            <Button size="sm" variant="light" className="shrink-0 self-center" onPress={discard}>Descartar esta lectura</Button>
          </ModalContent>
        </Modal>
      )}

      {adding && <CodeSheet line={{ id: adding.id, description: adding.descripcion }} branch={b} initialSearch={adding.search ?? searchWords(adding.descripcion)} single={adding.total !== null && (rowPieces(adding) ?? (adding.unidad === "und" ? 1 : null)) ? (adding.total * pesos) / (adding.cantidad * (rowPieces(adding) ?? 1)) : null} cost={adding.total !== null ? `Costo $${money.format((adding.total * pesos) / (adding.cantidad * (rowPieces(adding) ?? 1)))} /${rowPieces(adding) ? "und" : adding.unidad}` : undefined} onPick={(code, name, fresh, price) => add(adding, code, name, fresh, price)} onClose={() => setAdding(null)} />}

      {conflicts && (
        // Closing it keeps the invoice's figures (and whatever she already changed).
        <Modal isOpen onClose={() => apply(conflicts, keep)} scrollBehavior="inside" {...SHEET}>
          <ModalContent className="max-h-[85dvh] gap-3 p-4">
            <p className="pr-8 text-base">La factura no coincide</p>
            <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
              {conflicts.filter((c) => !isNew(c.line.id) && (c.askQty || c.askCost)).map((c) => (
                <div key={c.line.id} className="flex shrink-0 flex-col gap-2 rounded-2xl bg-light/5 p-3">
                  <p className="text-sm">{cleanName(c.line.description)}</p>
                  {c.askQty && (
                    <>
                      <p className="text-xs text-soft-light">Cantidad</p>
                      {choice(`${c.line.id}:qty`, sayQty(c.qty, c.line.unit, linePieces(c.line)), sayQty(c.ordered, c.line.unit, linePieces(c.line)))}
                    </>
                  )}
                  {c.askCost && (
                    <>
                      <p className="text-xs text-soft-light">Costo por {c.line.unit}</p>
                      {choice(`${c.line.id}:cost`, `$${money.format(c.cost!)}`, `$${money.format(c.line.cost!)}`)}
                    </>
                  )}
                </div>
              ))}
            </div>
            <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} onPress={() => apply(conflicts, keep)}>Confirmar</Button>
          </ModalContent>
        </Modal>
      )}
    </>
  );
}
