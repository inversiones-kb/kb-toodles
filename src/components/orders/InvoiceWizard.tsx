"use client";

import LineName, { Searching, useSearching } from "@/components/orders/LineName";
import CostClash from "@/components/orders/CostClash";
import { useCreating } from "@/lib/create-in-background";
import InvoicePhotos from "@/components/orders/InvoicePhotos";
import { costOf, shown } from "@/components/orders/InvoiceDraft";
import { CodeSheet } from "@/components/orders/LineData";
import NameSync from "@/components/orders/NameSync";
import ProductOptions from "@/components/orders/ProductOptions";
import { SplitSheet } from "@/components/orders/SplitSheets";
import Photo from "@/components/reception/Photo";
import { asks, giveProduct } from "@/lib/give-product";
import { countedUnits } from "@/utils/orders.utils";
import { invoicePlace } from "@/utils/invoice-place";
import { isCounted, stageOf } from "@/utils/order-stage";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { linePieces, sayQty, searchWords, type ScannedPage } from "@/utils/invoice-match";
import { splitTotal } from "@/utils/split-line";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button, Modal, ModalContent, Progress } from "@heroui/react";
import { IconArrowLeft, IconCheck, IconPhoto, IconX } from "@tabler/icons-react";
import { motion } from "framer-motion";
import { useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

const single = (l: OrderLine) => (l.cost && linePieces(l) ? l.cost / linePieces(l)! : null);
const hasDoubt = (l: OrderLine, b: BusinessBranch) => l.cost_doubt?.[b] !== undefined && !!l.cost;

/**
 * The invoice's rows as a form, one at a time: what the paper says, the choices, and on to the next. The rows memory
 * already knows are only listed at the end. Choices are saved at once, as on the cards (`give` is theirs).
 */
export default function InvoiceWizard({ order, branch: b, onClose, pages, photos }: { pages: ScannedPage[] | undefined; order: PurchaseOrder; branch: BusinessBranch; /** The store's photo of each row's sample, by row id. */ photos: Record<string, Partial<Record<BusinessBranch, string>>>; onClose: () => void }) {
  const draft = order.status === "DRAFT";
  const stage = draft ? "SENT" : stageOf(order, b);
  const give = (line: OrderLine, code: string, name: string, fresh: boolean) => giveProduct(b, line, code, name, fresh);
  // What the store added by itself is resolved on the order, once it went out.
  const lines = order.lines.filter((l) => (l.qty[b] ?? 0) > 0 && !(!draft && l.found?.[b]));
  const [zoom, setZoom] = useState<string | null>(null);
  const { snapshot } = useInventory(b);
  // Fixed when she opens it, so "back" returns to what she just answered.
  const [queue] = useState(() => lines.filter((l) => asks(l, b)).map((l) => l.id));
  const [at, setAt] = useState(0);
  // A row joined to another one (same product) is gone: the next one takes its place.
  const rows = queue.flatMap((id) => lines.find((l) => l.id === id) ?? []);
  const line: OrderLine | undefined = rows[at];
  const [picking, setPicking] = useState<{ id: string; fresh: boolean } | null>(null);
  const picked = picking && lines.find((l) => l.id === picking.id);
  const [splitting, setSplitting] = useState(false);
  const [paper, setPaper] = useState(false);
  const creating = useCreating((s) => s.pending);
  const searching = useSearching((s) => s.ids);

  const place = (l: OrderLine) => invoicePlace(l.source?.[b], [...new Set(lines.flatMap((x) => x.source?.[b]?.invoice ?? []))]);
  const productOf = (l: OrderLine) => snapshot?.products.find((p) => p.code === l.links[b]?.code);
  const choose = (l: OrderLine, code: string, name: string, fresh: boolean) => {
    give(l, code, name, fresh);
    // Still there (not joined to another row): on to the next.
    if (useOrderStore.getState().order!.lines.some((x) => x.id === l.id)) setAt((n) => n + 1);
  };

  const unlinked = lines.filter((l) => !l.links[b]).length;
  const doubts = lines.filter((l) => hasDoubt(l, b)).length;

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-3 overflow-hidden rounded-3xl bg-layer-2 p-4">
        <div className="flex shrink-0 items-center gap-2">
          <Button isIconOnly size="sm" variant="light" aria-label="Fila anterior" isDisabled={at === 0} onPress={() => setAt((n) => Math.min(n, rows.length) - 1)}>
            <IconArrowLeft size={20} />
          </Button>
          <Progress size="sm" color="success" aria-label="Filas revisadas" value={Math.min(at, rows.length)} maxValue={Math.max(rows.length, 1)} className="flex-1" />
          <span className="text-xs tabular-nums text-soft-light">{line ? `${at + 1} de ${rows.length}` : "Resumen"}</span>
          {!!pages?.length && (
            <Button isIconOnly size="sm" variant={paper ? "solid" : "light"} aria-label="Ver la factura" className="lg:hidden" onPress={() => setPaper((v) => !v)}>
              <IconPhoto size={20} />
            </Button>
          )}
          <Button isIconOnly size="sm" variant="light" aria-label="Volver al pedido" onPress={onClose}>
            <IconX size={20} />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 gap-4">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {paper ? (
          // The button above goes back to the row.
          <InvoicePhotos pages={pages} className="min-h-0 flex-1" />
        ) : line ? (
          <motion.div key={line.id} initial={{ opacity: 0, x: 32 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }} className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="shrink-0 text-center">
              {photos[line.id]?.[b] && (
                <button type="button" aria-label="Ver la foto de la muestra" onClick={() => setZoom(photos[line.id]![b]!)} className="mb-2 inline-block">
                  <Photo src={photos[line.id]![b]!} className="h-40 w-32 rounded-xl" />
                </button>
              )}
              <p className="text-xs text-soft-light">La factura dice{place(line) ? ` · ${place(line)}` : ""}</p>
              <p className="text-2xl font-semibold">
                <LineName key={line.id} line={line} branch={b} />
              </p>
              {searching[line.id] && <Searching />}
              <p className="text-sm text-soft-light">
                {sayQty(line.qty[b]!, line.unit, linePieces(line))}
                {line.cost ? ` · ${costOf(line, b)}` : ""}
              </p>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              {hasDoubt(line, b) ? (
                <CostClash paper={line.cost_doubt![b]!} fromTotal={line.cost! / shown(line, b).n} unit={shown(line, b).unit} onPick={(v) => useOrderStore.getState().patchLine(line.id, { cost: Math.round(v * shown(line, b).n), cost_doubt: { ...line.cost_doubt, [b]: undefined } })} />
              ) : creating[`${line.id}:${b}`] ? (
                <p className="animate-pulse text-center text-sm">Creando en ADN: {creating[`${line.id}:${b}`]}</p>
              ) : line.links[b] ? (
                <>
                  <p className={`text-center text-sm ${line.suggested?.[b] ? "text-warning" : "text-success"}`}>{line.suggested?.[b] ? "¿Es este?" : "Quedó como"}</p>
                  <div className={`rounded-2xl p-4 ${line.suggested?.[b] ? "bg-warning/10" : "bg-success/10"}`}>
                    <p className="text-base">{productOf(line)?.name ?? line.links[b]!.name}</p>
                    <p className="text-sm text-soft-light">
                      {line.links[b]!.code}
                      {productOf(line) ? ` · venta $${money.format(productOf(line)!.price)} · existencia ${money.format(productOf(line)!.stock)}` : ""}
                    </p>
                  </div>
                  {!line.suggested?.[b] && <NameSync line={line} branch={b} />}
                </>
              ) : line.options?.[b] && !searching[line.id] ? (
                <ProductOptions key={line.options[b]![0]?.code} className="lg:grid-cols-2" text={line.description} branch={b} options={line.options[b]!} ambiguous={line.ambiguous?.[b]} onPick={(code, name) => choose(line, code, name, false)} />
              ) : (
                <p className="text-center text-sm text-soft-light">No hay sugerencias para esta fila.</p>
              )}
            </div>
            {!hasDoubt(line, b) && (
              <div className="flex shrink-0 flex-col gap-2">
                {line.links[b] && (
                  <Button color="success" className="h-14 text-base font-semibold" startContent={<IconCheck size={20} />} onPress={() => (line.suggested?.[b] ? choose(line, line.links[b]!.code, line.links[b]!.name, !!line.is_new?.[b]) : setAt((n) => n + 1))}>
                    {line.suggested?.[b] ? "Sí, es este" : "Siguiente"}
                  </Button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="flat" className="h-12" onPress={() => setPicking({ id: line.id, fresh: false })}>Es otro</Button>
                  <Button variant="flat" className="h-12" onPress={() => setPicking({ id: line.id, fresh: true })}>Es nuevo</Button>
                </div>
                {!line.split && stage !== "ARRIVED" && (stage === "COUNTED" ? isCounted(line, b) && !line.verified?.[b] : stage === "SENT") && splitTotal(line, b).total > 1 && (
                  <Button variant="light" size="sm" onPress={() => setSplitting(true)}>Son varios códigos (tallas, colores…)</Button>
                )}
                {asks(line, b) && (
                  <Button variant="light" size="sm" onPress={() => setAt((n) => n + 1)}>Dejar para después</Button>
                )}
              </div>
            )}
          </motion.div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <p className="shrink-0 text-center text-lg font-semibold">{unlinked || lines.some((l) => asks(l, b)) ? "Revisa lo que falta" : "Todo tiene su producto"}</p>
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              {/* What still needs her goes first. Any row can be tapped to change its product. */}
              {[...lines].sort((x, y) => Number(asks(y, b)) - Number(asks(x, b))).map((l) => {
                const p = productOf(l);
                const cheap = !!p && !!single(l) && p.price < single(l)!;
                return (
                  <button key={l.id} type="button" className={`shrink-0 rounded-xl px-3 py-2 text-left ${asks(l, b) ? "bg-warning/10" : "bg-success/10"}`} onClick={() => setPicking({ id: l.id, fresh: false })}>
                    <span className="block text-xs text-soft-light">{l.description} · {sayQty(l.qty[b]!, l.unit, linePieces(l))}</span>
                    <span className="block text-sm">{l.links[b] ? `${p?.name ?? l.links[b]!.name} · ${l.links[b]!.code}` : creating[`${l.id}:${b}`] ? `Creando en ADN: ${creating[`${l.id}:${b}`]}` : "Sin producto"}</span>
                    {cheap && <span className="block text-xs text-warning">Se vende por menos del costo</span>}
                  </button>
                );
              })}
            </div>
            <Button
              className={`h-14 shrink-0 text-base font-semibold ${MAIN_BUTTON}`}
              isDisabled={draft && doubts > 0}
              onPress={() => {
                if (draft) useOrderStore.getState().setStatus("SENT");
                onClose();
              }}
            >
              {!draft ? "Listo, volver al pedido" : doubts > 0 ? `Falta revisar ${doubts} ${doubts === 1 ? "costo" : "costos"}` : "Crear pedido"}
            </Button>
          </div>
        )}

        </div>
        {pages?.length !== 0 && <InvoicePhotos pages={pages} className="hidden min-h-0 w-[26rem] shrink-0 lg:flex" />}
        </div>

        {/* Split, the row is gone and the next one takes its place. */}
        {splitting && line && <SplitSheet line={line} counted={stage === "COUNTED" ? (countedUnits(line, b) ?? 0) : undefined} branch={b} onClose={() => setSplitting(false)} />}
        {picked && (
          <CodeSheet
            line={{ id: picked.id, description: picked.description }}
            branch={b}
            startNew={picking.fresh}
            // From the summary there is no next row to move to.
            onQueued={() => picked.id === line?.id && setAt((n) => n + 1)}
            initialSearch={picked.search?.[b] ?? searchWords(picked.description)}
            cost={picked.cost ? `Costo ${costOf(picked, b)}` : undefined}
            single={single(picked)}
            current={picked.links[b]}
            price={picked.price}
            onPick={(code, name, fresh, price) => {
              if (price) useOrderStore.getState().patchLine(picked.id, { price });
              const now = useOrderStore.getState().order!.lines.find((l) => l.id === picked.id)!;
              // From the summary there is no next row to move to.
              if (picked.id === line?.id) choose(now, code, name, fresh);
              else give(now, code, name, fresh);
            }}
            onClose={() => setPicking(null)}
          />
        )}
        {zoom && (
          <Modal isOpen onClose={() => setZoom(null)} placement="center" backdrop="blur" classNames={{ base: "m-3 w-auto max-w-none", closeButton: "end-3 top-3 z-10 bg-background/80 text-xl" }}>
            <ModalContent className="p-2">
              <Photo src={zoom} alt="Foto de la muestra" fit="object-contain" className="aspect-[4/5] w-[min(calc(100vw-2.5rem),calc(80dvh-8rem))] shrink-0 rounded-xl" />
            </ModalContent>
          </Modal>
        )}
    </div>
  );
}
