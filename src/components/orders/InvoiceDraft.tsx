"use client";

import LineName, { Searching, useSearching } from "@/components/orders/LineName";
import AdnEdit from "@/components/orders/AdnEdit";
import CostClash from "@/components/orders/CostClash";
import { useCreating } from "@/lib/create-in-background";
import InvoicePhotos, { useInvoicePages } from "@/components/orders/InvoicePhotos";
import InvoiceWizard, { asks } from "@/components/orders/InvoiceWizard";
import NameSync from "@/components/orders/NameSync";
import QtyFix from "@/components/orders/QtyFix";
import { CodeSheet } from "@/components/orders/LineData";
import ProductOptions from "@/components/orders/ProductOptions";
import SplitCard from "@/components/orders/SplitCard";
import { GroupPriceSheet, SplitSheet } from "@/components/orders/SplitSheets";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import { learnFromInvoice } from "@/lib/learn-invoice";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { filterInventory } from "@/utils/inventory.utils";
import { linePieces, sayQty, searchWords } from "@/utils/invoice-match";
import { cleanName } from "@/utils/orders.utils";
import { splitTotal } from "@/utils/split-line";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button, Input, Progress } from "@heroui/react";
import { IconCheck, IconChevronRight, IconPlus, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** Half a dozen is shown as 6 und: its cost too is then per single one. `n` = how many of those shown make one order unit. */
export function shown(l: OrderLine, b: BusinessBranch) {
  const per = linePieces(l);
  const n = per && !Number.isInteger(l.qty[b]!) ? per : 1;
  return { n, unit: n === 1 ? l.unit : "und" };
}

/** The cost of one single unit when the pieces are known ("$1.500 /und"): it is what compares with a sale price. */
export function costOf(l: OrderLine, b: BusinessBranch) {
  const u = shown(l, b);
  const per = linePieces(l);
  return per && per > 1 ? "$" + money.format(l.cost! / per) + " /und" : "$" + money.format(l.cost! / u.n) + " /" + u.unit;
}

/** On the card: that cost in sight, and the price of the dozen or box beside it, quieter. */
function Cost({ line: l, branch: b }: { line: OrderLine; branch: BusinessBranch }) {
  const u = shown(l, b);
  const per = linePieces(l);
  return (
    <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-soft-light">
      <span className="whitespace-nowrap">
        <span className="text-base font-medium text-light">${money.format(l.cost! / (per && per > 1 ? per : u.n))}</span> c/{per ? "und" : u.unit}
      </span>
      {u.unit !== "und" && per && per > 1 && (
        <span className="whitespace-nowrap">
          ${money.format(l.cost! / u.n)} la {u.unit}
        </span>
      )}
    </p>
  );
}

/** How far the matching is, for the screen's fixed header: ready = a product she accepted and no cost left to answer. */
export function DraftProgress({ order }: { order: PurchaseOrder }) {
  const rows = BUSINESS_BRANCHES.filter((b) => order.from_invoice?.[b]).flatMap((b) =>
    order.lines.filter((l) => (l.qty[b] ?? 0) > 0).map((l) => !!l.links[b] && !l.suggested?.[b] && !(l.cost_doubt?.[b] !== undefined && !!l.cost)),
  );
  const ready = rows.filter(Boolean).length;
  if (!rows.length) return null;
  const all = ready === rows.length;
  return (
    <div className="flex items-center gap-2">
      <span className={`text-xs tabular-nums ${all ? "text-success" : "text-soft-light"}`}>
        {ready}/{rows.length}
      </span>
      <Progress size="sm" className="flex-1" aria-label={`${ready} de ${rows.length} productos listos`} color={all ? "success" : "warning"} value={ready} maxValue={rows.length} />
    </div>
  );
}

/**
 * An order born from an invoice, before it goes to the store: one card per invoice row, each given its product here.
 * They are ordinary order lines, so every choice is saved at once.
 */
export default function InvoiceDraft({ order, branch: b, sent = false, locked = false }: { order: PurchaseOrder; branch: BusinessBranch; /** The order already went to the store: no «Crear pedido». */ sent?: boolean; /** The goods are there: she only says which product each row is, so no count is lost. */ locked?: boolean }) {
  // What the store added by itself has its own box, once the order went out.
  const lines = order.lines.filter((l) => (l.qty[b] ?? 0) > 0 && !(sent && l.found?.[b]));
  const { snapshot } = useInventory(b);
  const creating = useCreating((s) => s.pending);
  const searching = useSearching((s) => s.ids);
  const pages = useInvoicePages(order.id, b);
  const [picking, setPicking] = useState<OrderLine | null>(null);
  const [oneByOne, setOneByOne] = useState(false);
  const [splitting, setSplitting] = useState<{ line: OrderLine; group?: OrderLine[] } | null>(null);
  const [pricing, setPricing] = useState<string | null>(null);
  const pending = lines.filter((l) => asks(l, b)).length;
  const [rate, setRate] = useState(String(order.usd_rate ?? ""));
  // What she just changed in ADN, over the inventory loaded before.
  const [edited, setEdited] = useState<Record<string, { name: string; price: number }>>({});
  const unlinked = lines.filter((l) => !l.links[b]).length;
  // A cost the paper contradicts changes the invoice's total: it is answered before the order is made.
  const doubts = lines.filter((l) => l.cost_doubt?.[b] !== undefined && !!l.cost).length;
  // Green says nothing is left to look at.
  const ready = !unlinked && !doubts && lines.every((l) => !l.suggested?.[b]);

  const give = (line: OrderLine, code: string, name: string, fresh: boolean, suggested = false) => {
    const store = useOrderStore.getState();
    const all = store.order!.lines;
    const same = all.find((l) => l.id !== line.id && l.links[b]?.code === code && (l.qty[b] ?? 0) > 0);
    // Joining two rows would throw away what the store already counted on one of them.
    const counted = (l: OrderLine) => l.counted?.[b] !== undefined || !!l.photo?.[b];
    if (same && !counted(same) && !counted(line)) {
      // A suggestion never joins two rows by itself.
      if (suggested) return;
      // Two rows of the invoice for one product: one line, adding up.
      store.setLines(all.filter((l) => l.id !== line.id).map((l) => (l.id === same.id ? { ...l, qty: { ...l.qty, [b]: l.qty[b]! + line.qty[b]! } } : l)));
      learnFromInvoice(order.id, line, b, { code, name });
      return void toast.success(`Sumado a ${cleanName(same.links[b]!.name)}`);
    }
    store.patchLine(line.id, { links: { ...line.links, [b]: { code, name } }, is_new: { ...line.is_new, [b]: fresh }, suggested: { ...line.suggested, [b]: suggested } });
    if (!suggested) learnFromInvoice(order.id, line, b, { code, name });
  };

  // A row the inventory search answers with exactly one product is offered already chosen, to be checked. One at a time.
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (!snapshot) return;
    for (const l of lines) {
      if (l.links[b] || l.options?.[b] || tried.current.has(l.id)) continue;
      tried.current.add(l.id);
      const q = searchWords(l.description);
      const hits = q ? filterInventory(snapshot.products, { search: q, category: "", maxStock: null }) : [];
      if (hits.length === 1) return give(l, hits[0].code, hits[0].name, false, true);
    }
  });

  // A new rate moves the costs that came from the dollar invoice.
  const applyRate = () => {
    const next = Number(rate);
    const before = order.usd_rate;
    if (!before || !(next > 0) || next === before) return;
    const store = useOrderStore.getState();
    store.setLines(store.order!.lines.map((l) => (l.cost && l.source?.[b] ? { ...l, cost: Math.round((l.cost / before) * next) } : l)));
    store.patchOrder({ usd_rate: next });
    localStorage.setItem("usd_cop_rate", String(next));
  };

  return (
    <div className="flex items-start gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      {!!order.usd_rate && <Input type="number" inputMode="numeric" size="sm" label="Factura en dólares: tasa (pesos por dólar)" className="shrink-0" value={rate} onValueChange={setRate} onBlur={applyRate} />}
      {/* A quiet way in: the screen already has its one main button. */}
      {pending > 0 && !locked && (
        <Button size="sm" variant="light" className="shrink-0 self-end text-soft-light" endContent={<IconChevronRight size={16} />} onPress={() => setOneByOne(true)}>
          Ver una por una
        </Button>
      )}
      {lines.map((l) => {
        const link = l.links[b];
        const guess = !!link && !!l.suggested?.[b];
        // The cost is asked first, alone.
        const doubt = l.cost_doubt?.[b] !== undefined && !!l.cost;
        const inAdn = link && (edited[link.code] ?? snapshot?.products.find((p) => p.code === link.code));
        const price = inAdn?.price;
        if (l.split) {
          const group = lines.filter((x) => x.split?.id === l.split!.id);
          // Drawn once, where its first code is. A row whose code was taken off falls back to a card of its own.
          if (group.every((x) => x.links[b])) {
            if (group[0].id !== l.id) return null;
            return (
              <SplitCard
                key={l.split.id}
                group={group}
                branch={b}
                inAdn={(code) => edited[code] ?? snapshot?.products.find((p) => p.code === code)}
                onPick={setPicking}
                onShare={() => setSplitting({ line: l, group })}
                onPrice={() => setPricing(l.split!.id)}
                locked={locked}
                onEdited={(code, now) => setEdited((v) => ({ ...v, [code]: now }))}
              />
            );
          }
        }
        return (
          <div key={l.id} className={`flex shrink-0 flex-col gap-2 rounded-2xl p-3 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:grid-rows-[repeat(5,auto)_1fr] lg:gap-x-3 ${doubt ? "bg-orange-500/10" : !link ? (l.options?.[b] ? "bg-warning/10" : "bg-light/5") : guess ? "bg-warning/10" : "bg-success/10"}`}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <LineName line={l} branch={b} />
                </p>
                <div className="text-xs text-soft-light">
                  {locked ? sayQty(l.qty[b]!, l.unit, linePieces(l)) : <QtyFix value={l.qty[b]! * shown(l, b).n} text={sayQty(l.qty[b]!, l.unit, linePieces(l))} onSave={(v) => useOrderStore.getState().patchLine(l.id, { qty: { ...l.qty, [b]: v / shown(l, b).n } })} />}
                  {shown(l, b).unit !== "und" && (linePieces(l) ?? 0) > 1 ? ` · ${money.format(l.qty[b]! * linePieces(l)!)} und` : ""}
                </div>
                {!!l.cost && <Cost line={l} branch={b} />}
              </div>
              {!locked && (
                <Button isIconOnly size="sm" variant="light" aria-label={`Quitar ${l.description}`} onPress={() => useOrderStore.getState().removeLine(l.id)}>
                  <IconX size={16} />
                </Button>
              )}
            </div>
            {doubt && (
              <CostClash paper={l.cost_doubt![b]!} fromTotal={l.cost! / shown(l, b).n} unit={shown(l, b).unit} onPick={(v) => useOrderStore.getState().patchLine(l.id, { cost: Math.round(v * shown(l, b).n), cost_doubt: { ...l.cost_doubt, [b]: undefined } })} />
            )}
            {creating[`${l.id}:${b}`] ? (
              <p className="animate-pulse rounded-xl bg-light/10 px-3 py-2 text-sm lg:col-start-2 lg:row-start-1 lg:self-start">
                {creating[`${l.id}:${b}`]}
                <span className="block text-xs text-soft-light">Creando en ADN…</span>
              </p>
            ) : doubt ? null : link ? (
              <>
                <button type="button" className="w-full rounded-xl bg-light/10 px-3 py-2 text-left text-sm lg:col-start-2 lg:row-start-1 lg:self-start" onClick={() => setPicking(l)}>
                  {inAdn?.name ?? link.name}
                  <span className="block text-xs text-soft-light">
                    {link.code}
                    {price ? ` · venta $${money.format(price)}` : ""}
                  </span>
                </button>
                {!guess && inAdn && (
                  <AdnEdit key={link.code} branch={b} code={link.code} name={inAdn.name} price={inAdn.price} onDone={(name, newPrice) => {
                    setEdited((v) => ({ ...v, [link.code]: { name, price: newPrice } }));
                    useOrderStore.getState().patchLine(l.id, { links: { ...l.links, [b]: { code: link.code, name } }, price: newPrice });
                  }} />
                )}
                {!guess && <NameSync line={l} branch={b} />}
                {guess && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button size="sm" variant="flat" onPress={() => setPicking(l)}>Es otro</Button>
                    <Button size="sm" variant="flat" color="success" startContent={<IconCheck size={16} />} onPress={() => give(l, link.code, link.name, !!l.is_new?.[b])}>
                      Sí, es este
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <>
                {searching[l.id] && <Searching className="lg:col-start-2 lg:row-span-6 lg:row-start-1 lg:self-start" />}
                {!searching[l.id] && l.options?.[b] && <ProductOptions className="lg:col-start-2 lg:row-span-6 lg:row-start-1 lg:grid-cols-2 2xl:grid-cols-3" text={l.description} branch={b} options={l.options[b]!} ambiguous={l.ambiguous?.[b]} onPick={(code, name) => give(l, code, name, false)} />}
                <Button size="sm" variant="flat" startContent={<IconPlus size={16} />} onPress={() => setPicking(l)}>
                  {l.options?.[b] ? "Es otro" : "Elegir producto"}
                </Button>
              </>
            )}
            {!locked && !doubt && !l.split && splitTotal(l, b).total > 1 && (
              <Button size="sm" variant="light" className="text-soft-light" onPress={() => setSplitting({ line: l })}>
                Son varios códigos (tallas, colores…)
              </Button>
            )}
          </div>
        );
      })}
      {/* Where the thumb is. */}
      {!sent && <div className="sticky bottom-0 z-30 flex shrink-0 flex-col gap-1 lg:items-end bg-layer-2 pt-3 max-sm:-bottom-3 max-sm:-mx-3 max-sm:-mb-3 max-sm:p-3">
        <p className="text-center text-xs text-soft-light">
          {BUSINESS_BRANCH_MAP[b].title} lo contará cuando llegue.{unlinked > 0 && " Los productos que faltan puedes ponerlos después."}
        </p>
        <Button
          color={ready ? "success" : "default"}
          className={`w-full transition-all lg:w-96 ${ready ? "h-16 text-lg font-semibold shadow-[0_0_24px] shadow-success/50" : `h-12 ${MAIN_BUTTON}`}`}
          startContent={ready ? <IconCheck size={24} stroke={3} /> : null}
          isDisabled={doubts > 0}
          onPress={() => useOrderStore.getState().setStatus("SENT")}
        >
          {doubts > 0 ? `Falta revisar ${doubts} ${doubts === 1 ? "costo" : "costos"}` : "Crear pedido"}
        </Button>
      </div>}

      {splitting && <SplitSheet {...splitting} branch={b} onClose={() => setSplitting(null)} />}
      {pricing && <GroupPriceSheet lines={lines.filter((l) => l.split?.id === pricing)} branch={b} onClose={() => setPricing(null)} />}
      {oneByOne && <InvoiceWizard pages={pages} order={order} branch={b} give={give} onClose={() => setOneByOne(false)} />}
      {picking && <CodeSheet line={{ id: picking.id, description: picking.description }} branch={b} initialSearch={picking.search?.[b] ?? searchWords(picking.description)} cost={picking.cost ? `Costo ${costOf(picking, b)}` : undefined} single={picking.cost && linePieces(picking) ? picking.cost / linePieces(picking)! : null} current={picking.links[b]} price={picking.price} onPick={(code, name, fresh, price) => { give(picking, code, name, fresh); if (price) useOrderStore.getState().patchLine(picking.id, { price }); }} onClose={() => setPicking(null)} />}
    </div>
      {pages?.length !== 0 && <InvoicePhotos pages={pages} className="sticky top-0 hidden max-h-[65dvh] w-72 shrink-0 lg:flex xl:w-96" />}
    </div>
  );
}
