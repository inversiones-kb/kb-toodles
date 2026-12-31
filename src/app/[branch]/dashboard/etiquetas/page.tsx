"use client";

import { toast } from "sonner";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams } from "next/navigation";
import { Button, Input, Spinner } from "@heroui/react";
import { IconMinus, IconPlus, IconPrinter, IconSearch, IconX } from "@tabler/icons-react";
import JsBarcode from "jsbarcode";
import useInventory from "@/hooks/useInventory";
import { BusinessBranch } from "@/types/businessBranch.types";
import { authFetch } from "@/lib/auth-fetch";
import { filterInventory } from "@/utils/inventory.utils";
import { labelRows, LabelRow, LABELS_PER_ROW, orderLabels } from "@/utils/labels";
import { PurchaseOrder, PurchaseOrderSummary } from "@/validations/purchase-order.validations";

const LABEL_W = 32;
const LABEL_H = 25;
// Paper to create in the printer. It has to be taller than wide or the browser turns it; with die-cut labels the printer
// takes one row from each page and moves to the next cut, so the rest of the page costs nothing.
const PAPER_H = 109;
/** Paper measures in mm, adjusted by printing a test and remembered on this computer. */
const FIT = { gap: 2, left: 2, top: -1 };
const FIT_LABELS: Record<keyof typeof FIT, string> = { gap: "Espacio entre etiquetas", left: "Margen izquierdo", top: "Bajar (negativo sube)" };

function Barcode({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    JsBarcode(svg, code, { format: "CODE128", displayValue: false, margin: 0, width: 1, height: 40 });
    // 0.375 mm a bar is exactly 3 dots of the printer (203 dpi): thinner or uneven bars do not scan well.
    const modules = parseFloat(svg.getAttribute("width") ?? "0");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.style.width = `${Math.min(modules * 0.375, LABEL_W - 3)}mm`;
    svg.style.height = "7mm";
  }, [code]);
  return <svg ref={ref} shapeRendering="crispEdges" />;
}

function Strip({ rows, fit }: { rows: LabelRow[]; fit: typeof FIT }) {
  const width = fit.left * 2 + LABEL_W * LABELS_PER_ROW + fit.gap * (LABELS_PER_ROW - 1);
  const cell = { width: `${LABEL_W}mm`, height: `${LABEL_H - 1}mm` };
  return rows.map((row, i) => (
        <div
          key={i}
          className="flex overflow-hidden bg-white text-black [print-color-adjust:exact]"
          style={{ width: `${width}mm`, height: `${LABEL_H}mm`, flexShrink: 0, paddingLeft: `${fit.left}mm`, position: "relative", top: `${fit.top}mm`, gap: `${fit.gap}mm`, breakAfter: "page", fontFamily: "Arial, sans-serif", lineHeight: 1.1 }}
        >
          {"separator" in row
            ? [
                { small: "EMPIEZA", big: row.separator.code, size: "13pt" },
                { small: "", big: row.separator.name, size: "8pt" },
                { small: "unidades", big: String(row.separator.qty), size: "17pt" },
              ].map((part, k) => (
                <div key={k} className="flex flex-col items-center justify-between overflow-hidden text-center" style={cell}>
                  <div className="w-full bg-black" style={{ height: "4mm" }} />
                  <div>
                    <p className="line-clamp-3 font-bold" style={{ fontSize: part.size }}>
                      {part.big}
                    </p>
                    {part.small && <p style={{ fontSize: "6.5pt" }}>{part.small}</p>}
                  </div>
                  <div className="w-full bg-black" style={{ height: "4mm" }} />
                </div>
              ))
            : row.cells.map((label, k) => (
                <div key={k} className="flex flex-col items-center justify-center overflow-hidden text-center" style={cell}>
                  {label && (
                    <>
                      {/* A wide label: the logo beside the name, so the logo can be bigger and the bars keep the full width. */}
                      <div className="flex items-center" style={{ width: "29.5mm", height: "11.5mm", gap: "1mm" }}>
                        {/* The logo in solid black with thicker lines: its own hairlines print as dots at the printer's 203 dpi. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-label.svg" alt="" style={{ height: "10.5mm" }} />
                        <p className="line-clamp-3 flex-1 text-left font-bold" style={{ fontSize: "7pt" }}>
                          {label.name}
                        </p>
                      </div>
                      <Barcode code={label.code} />
                      <p style={{ fontSize: "7.5pt" }}>{label.code}</p>
                    </>
                  )}
                </div>
              ))}
        </div>
  ));
}

type Item = { code: string; qty: number };

/** Orders whose goods are already in this store, newest first. */
function OrderPicker({ branch, onPick }: { branch: BusinessBranch; onPick: (id: string) => void }) {
  const [orders, setOrders] = useState<PurchaseOrderSummary[]>();
  useEffect(() => {
    authFetch("/api/orders")
      .then((r) => r.json())
      .then((data) => setOrders(data.orders ?? []))
      .catch(() => setOrders([]));
  }, []);
  const arrived = orders?.filter((o) => o.branches.includes(branch) && !["DRAFT", "SENT"].includes(o.status)).slice(0, 8);
  if (!arrived) return <Spinner size="sm" className="self-start" />;
  if (!arrived.length) return <p className="text-sm text-soft-light">No hay pedidos recibidos.</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {arrived.map((o) => (
        <button key={o.id} type="button" onClick={() => onPick(o.id)} className="rounded-2xl bg-light/5 p-3 text-left hover:bg-light/10">
          <p className="truncate font-medium">{o.supplier || "Sin proveedor"}</p>
          <p className="truncate text-xs text-soft-light">
            {o.line_count} productos · {new Date(o.created_at).toLocaleDateString("es-VE", { day: "numeric", month: "short" })} · {o.ref || o.auto_ref}
          </p>
        </button>
      ))}
    </div>
  );
}

export default function EtiquetasPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const products = snapshot?.products ?? [];
  const [items, setItems] = useState<Item[]>([]);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [fit, setFit] = useState(FIT);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState<string>();

  const loadOrder = useCallback(
    async (id: string) => {
      const data = await authFetch(`/api/orders/${id}`)
        .then((r) => r.json())
        .catch(() => null);
      if (!data?.success) return setSource("No se pudo abrir el pedido.");
      const order = data.order as PurchaseOrder;
      const made = orderLabels(order.lines, branch);
      setItems(made.items);
      setMissing(made.missing);
      setSource(order.supplier || "Pedido sin proveedor");
    },
    [branch],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("order");
    if (id) loadOrder(id);
    try {
      setFit({ ...FIT, ...JSON.parse(localStorage.getItem("label_fit") ?? "{}") });
    } catch {}
    setReady(true);
  }, [loadOrder]);

  const byCode = new Map(products.map((p) => [p.code, p]));
  const found = search.trim().length > 1 ? filterInventory(products, { search, category: "", maxStock: null }).slice(0, 6) : [];
  const printable = items.flatMap((item) => (byCode.has(item.code) ? [{ ...item, name: byCode.get(item.code)!.name }] : []));
  const rows = labelRows(printable);
  const labels = printable.reduce((sum, item) => sum + item.qty, 0);
  const sample = printable.find((item) => item.qty > 0);
  /** La Fría prints on its depot printer from anywhere; Colón still prints from the computer it is on. */
  const remote = branch === "la-fria";
  const send = async (what: string, list: typeof printable) => {
    setSending(what);
    try {
      const data = await authFetch("/api/labels/print", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, items: list.filter((i) => i.qty > 0).map(({ code, name, qty }) => ({ code, name, qty })) }) }).then((r) => r.json());
      if (data.success) toast.success("Enviado a la impresora del depósito");
      else toast.error(data.message);
    } catch {
      toast.error("No se pudo enviar");
    } finally {
      setSending(undefined);
    }
  };
  const setQty = (code: string, qty: number) => setItems((all) => all.map((item) => (item.code === code ? { ...item, qty: Math.max(0, Math.floor(qty) || 0) } : item)));
  const add = (code: string) => {
    setItems((all) => (all.some((item) => item.code === code) ? all : [...all, { code, qty: 3 }]));
    setSearch("");
  };
  const clear = () => {
    setItems([]);
    setMissing([]);
    setSource("");
    window.history.replaceState(null, "", window.location.pathname);
  };
  const adjust = (key: keyof typeof FIT, value: string) => {
    const next = { ...fit, [key]: Number(value) || 0 };
    setFit(next);
    localStorage.setItem("label_fit", JSON.stringify(next));
  };
  const width = fit.left * 2 + LABEL_W * LABELS_PER_ROW + fit.gap * (LABELS_PER_ROW - 1);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5 lg:flex-row lg:overflow-hidden">
      <section className="flex min-h-0 flex-1 flex-col gap-3 lg:overflow-y-auto">
        <h1 className="text-xl font-semibold">Etiquetas</h1>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Input aria-label="Buscar producto" placeholder="Buscar producto por nombre o código" size="lg" value={search} onValueChange={setSearch} isClearable startContent={<IconSearch size={18} />} />
        {search.trim().length > 1 && (
          <div className="flex shrink-0 flex-col gap-1">
            {found.map((p) => (
              <button key={p.code} type="button" onClick={() => add(p.code)} className="flex items-center gap-3 rounded-xl bg-light/5 p-3 text-left hover:bg-light/10">
                <IconPlus size={18} className="shrink-0 text-primary" />
                <span className="flex-1 text-sm">{p.name}</span>
                <span className="text-xs text-soft-light">{p.code}</span>
              </button>
            ))}
            {!found.length && <p className="text-sm text-soft-light">{isLoading ? "Cargando productos…" : "No se encontró."}</p>}
          </div>
        )}

        {!items.length ? (
          <>
            <p className="mt-2 text-sm font-medium">O toca un pedido que ya llegó:</p>
            <OrderPicker branch={branch} onPick={loadOrder} />
            {source && <p className="text-sm text-warning">{missing.length ? "Sus productos aún no tienen código." : source}</p>}
          </>
        ) : (
          <>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="font-medium">{source || "Productos"}</p>
              <Button size="sm" variant="light" onPress={clear}>
                Empezar de nuevo
              </Button>
            </div>
            {!!missing.length && <p className="rounded-xl bg-warning/10 p-3 text-sm text-warning">Sin código, no se imprimen: {missing.join(", ")}</p>}
            {items.map((item) => (
              <div key={item.code} className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-light/5 p-3">
                <div className="min-w-40 flex-1">
                  <p className="text-sm font-medium">{byCode.get(item.code)?.name ?? (isLoading ? "Cargando…" : "No existe en esta tienda")}</p>
                  <p className="text-xs text-soft-light">{item.code}</p>
                </div>
                <Button isIconOnly variant="flat" aria-label="Una menos" onPress={() => setQty(item.code, item.qty - 1)}>
                  <IconMinus size={18} />
                </Button>
                <Input aria-label="Cantidad de etiquetas" type="number" min={0} className="w-20" classNames={{ input: "text-center text-base font-semibold" }} value={String(item.qty)} onValueChange={(v) => setQty(item.code, Number(v))} />
                <Button isIconOnly variant="flat" aria-label="Una más" onPress={() => setQty(item.code, item.qty + 1)}>
                  <IconPlus size={18} />
                </Button>
                {remote && (
                  <Button isIconOnly variant="flat" color="success" aria-label="Imprimir solo este producto" isDisabled={!!sending || !item.qty || !byCode.has(item.code)} isLoading={sending === item.code} onPress={() => send(item.code, printable.filter((x) => x.code === item.code))}>
                    <IconPrinter size={18} />
                  </Button>
                )}
                <Button isIconOnly variant="light" aria-label="Quitar" onPress={() => setItems(items.filter((x) => x.code !== item.code))}>
                  <IconX size={18} />
                </Button>
              </div>
            ))}
          </>
        )}
      </section>

      <aside className="flex shrink-0 flex-col gap-3 lg:w-[26rem] lg:overflow-y-auto">
        <Button color="primary" className="h-16 shrink-0 text-lg font-semibold" isDisabled={!rows.length || !!sending} isLoading={sending === "all"} startContent={<IconPrinter size={22} />} onPress={() => (remote ? send("all", printable) : window.print())}>
          {rows.length ? `Imprimir ${labels} etiquetas` : "Elige qué imprimir"}
        </Button>
        {sample && (
          <>
            <p className="text-xs text-soft-light">Así sale: una tira negra avisa dónde empieza cada producto.</p>
            <div className="flex shrink-0 flex-col gap-1 self-start overflow-x-auto" style={{ zoom: 0.95 }}>
              <Strip rows={labelRows([{ ...sample, qty: 3 }]).map((row) => ("separator" in row ? { separator: sample } : row))} fit={{ ...fit, top: 0 }} />
            </div>
          </>
        )}
        {remote ? (
          <>
            <p className="text-sm text-soft-light">Sale en la impresora del depósito, desde cualquier teléfono o computadora.</p>
            <Button variant="light" size="sm" className="self-start text-soft-light" isDisabled={!rows.length} onPress={() => window.print()}>
              Imprimir desde este equipo
            </Button>
          </>
        ) : null}
        <details className="text-sm text-soft-light" open={!remote}>
          <summary className="cursor-pointer">Imprimir desde este equipo: ajustes</summary>
        <div className="rounded-2xl bg-light/5 p-3 text-sm">
          <p className="font-medium">En la ventana que se abre:</p>
          <ol className="list-inside list-decimal text-soft-light">
            <li>Destino: la impresora de etiquetas</li>
            <li>Diseño: Vertical</li>
            <li>Papel: ETIQUETA x4</li>
            <li>Márgenes: Ninguno</li>
          </ol>
        </div>
          <p className="py-2">
            El papel “ETIQUETA x4” mide ancho 100 mm × alto {PAPER_H} mm, etiquetas troqueladas. Toca estos números solo si sale corrido.
          </p>
          <div className="flex flex-col gap-2">
            {(Object.keys(FIT) as (keyof typeof FIT)[]).map((key) => (
              <Input key={key} type="number" step={0.5} label={`${FIT_LABELS[key]} (mm)`} value={String(fit[key])} onValueChange={(v) => adjust(key, v)} />
            ))}
          </div>
        </details>
      </aside>

      {/* What is printed: only the strip, one row a page, outside the app's frame. */}
      {ready &&
        createPortal(
          <div data-labels className="hidden print:block">
            {/* No page size on purpose: a page wider than tall is sent as "landscape" and the printer turns the paper. */}
            <style>{`@media print { @page { margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } body > *:not([data-labels]) { display: none !important; } }`}</style>
            <Strip rows={rows} fit={fit} />
          </div>,
          document.body,
        )}
    </div>
  );
}
