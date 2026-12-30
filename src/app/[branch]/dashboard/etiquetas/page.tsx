"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { IconPlus, IconPrinter } from "@tabler/icons-react";
import JsBarcode from "jsbarcode";
import useInventory from "@/hooks/useInventory";
import { BusinessBranch } from "@/types/businessBranch.types";
import { labelRows, LabelRow, LABELS_PER_ROW } from "@/utils/labels";

const LABEL_W = 32;
const LABEL_H = 25;
// The browser turns any paper wider than it is tall, so a printed page holds several rows: 4 make it taller than the roll.
const ROWS_PER_PAGE = 4;
const pageHeight = (rowGap: number) => ROWS_PER_PAGE * LABEL_H + (ROWS_PER_PAGE - 1) * rowGap;
const STORE_TITLE: Record<BusinessBranch, string> = { "la-fria": "El Smilazo de la Fría", colon: "El Smilazo de Colón" };
/** Paper measures in mm, adjusted by printing a test and remembered on this computer. */
const FIT = { gap: 2, left: 2, top: -1, rowGap: 3 };
const FIT_LABELS: Record<keyof typeof FIT, string> = { gap: "Espacio entre etiquetas", left: "Margen izquierdo", top: "Bajar (negativo sube)", rowGap: "Espacio entre filas" };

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
    svg.style.height = "9mm";
  }, [code]);
  return <svg ref={ref} shapeRendering="crispEdges" />;
}

function Strip({ rows, title, fit, paged }: { rows: LabelRow[]; title: string; fit: typeof FIT; paged?: boolean }) {
  const width = fit.left * 2 + LABEL_W * LABELS_PER_ROW + fit.gap * (LABELS_PER_ROW - 1);
  const cell = { width: `${LABEL_W}mm`, height: `${LABEL_H - 1}mm` };
  const strips = rows.map((row, i) => (
        <div
          key={i}
          className="flex overflow-hidden bg-white text-black [print-color-adjust:exact]"
          style={{ width: `${width}mm`, height: `${LABEL_H}mm`, flexShrink: 0, paddingLeft: `${fit.left}mm`, position: "relative", top: `${fit.top}mm`, gap: `${fit.gap}mm`, fontFamily: "Arial, sans-serif", lineHeight: 1.1 }}
        >
          {"separator" in row
            ? [row.separator.code, row.separator.name, `${row.separator.qty} und`].map((text, k) => (
                <div key={k} className="flex flex-col items-center justify-between overflow-hidden text-center" style={cell}>
                  <div className="w-full bg-black" style={{ height: "5mm" }} />
                  <p className="line-clamp-3 font-bold" style={{ fontSize: k === 1 ? "8pt" : "13pt" }}>
                    {text}
                  </p>
                  <div className="w-full bg-black" style={{ height: "5mm" }} />
                </div>
              ))
            : row.cells.map((label, k) => (
                <div key={k} className="flex flex-col items-center justify-center overflow-hidden text-center" style={cell}>
                  {label && (
                    <>
                      <p style={{ fontSize: "6pt" }}>{title}</p>
                      <p className="line-clamp-2 font-bold" style={{ fontSize: "7pt" }}>
                        {label.name}
                      </p>
                      <Barcode code={label.code} />
                      <p style={{ fontSize: "7pt" }}>{label.code}</p>
                    </>
                  )}
                </div>
              ))}
        </div>
  ));
  if (!paged) return <>{strips}</>;
  return (
    <>
      {Array.from({ length: Math.ceil(strips.length / ROWS_PER_PAGE) }, (_, page) => (
        // A hair shorter than the paper, so rounding never spills a blank page.
        <div key={page} className="flex flex-col overflow-hidden" style={{ height: `${pageHeight(fit.rowGap) - 0.5}mm`, rowGap: `${fit.rowGap}mm`, breakAfter: "page" }}>
          {strips.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE)}
        </div>
      ))}
    </>
  );
}

export default function EtiquetasPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const products = snapshot?.products ?? [];
  const [items, setItems] = useState([
    { code: "", qty: "4" },
    { code: "", qty: "4" },
  ]);
  const [fit, setFit] = useState(FIT);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    // ?items=091763:28,090545:12 fills the list: how an order will open this screen.
    const asked = new URLSearchParams(window.location.search).get("items");
    if (asked) setItems(asked.split(",").map((pair) => ({ code: pair.split(":")[0], qty: pair.split(":")[1] ?? "1" })));
    try {
      setFit({ ...FIT, ...JSON.parse(localStorage.getItem("label_fit") ?? "{}") });
    } catch {}
    setReady(true);
  }, []);

  const found = items.map((item) => products.find((p) => p.code === item.code.trim()));
  const rows = labelRows(items.flatMap((item, i) => (found[i] ? [{ code: found[i].code, name: found[i].name, qty: Math.floor(Number(item.qty)) || 0 }] : [])));
  const change = (i: number, key: "code" | "qty", value: string) => setItems(items.map((item, k) => (k === i ? { ...item, [key]: value } : item)));
  const adjust = (key: keyof typeof FIT, value: string) => {
    const next = { ...fit, [key]: Number(value) || 0 };
    setFit(next);
    localStorage.setItem("label_fit", JSON.stringify(next));
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5">
      <h1 className="text-xl font-semibold">Etiquetas</h1>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex max-w-2xl flex-col gap-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input aria-label="Código" placeholder="Código" className="w-32" value={item.code} onValueChange={(v) => change(i, "code", v)} />
            <Input aria-label="Cantidad" type="number" min={0} className="w-24" value={item.qty} onValueChange={(v) => change(i, "qty", v)} />
            <p className="flex-1 text-sm">{found[i]?.name ?? (item.code.trim() ? (isLoading ? "Buscando…" : "No existe ese código") : "")}</p>
          </div>
        ))}
        <Button variant="flat" size="sm" className="self-start" startContent={<IconPlus size={16} />} onPress={() => setItems([...items, { code: "", qty: "4" }])}>
          Otro producto
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FIT) as (keyof typeof FIT)[]).map((key) => (
          <Input key={key} type="number" step={0.5} label={`${FIT_LABELS[key]} (mm)`} className="w-56" value={String(fit[key])} onValueChange={(v) => adjust(key, v)} />
        ))}
      </div>
      <p className="text-sm text-soft-light">
        Papel en la impresora: <b>ancho 100 mm × alto {pageHeight(fit.rowGap)} mm</b>. En la ventana de imprimir: Diseño Vertical y Márgenes Ninguno.
      </p>
      <Button color="primary" className="shrink-0 self-start" isDisabled={!rows.length} startContent={<IconPrinter size={18} />} onPress={() => window.print()}>
        Imprimir {rows.length} filas
      </Button>
      <div className="flex shrink-0 flex-col gap-1">
        <Strip rows={rows} title={STORE_TITLE[branch]} fit={fit} />
      </div>
      {/* What is printed: only the strip, one row a page, outside the app's frame. */}
      {ready &&
        createPortal(
          <div data-labels className="hidden print:block">
            {/* No page size on purpose: a page wider than tall is sent as "landscape" and the printer turns the paper. */}
            <style>{`@media print { @page { margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } body > *:not([data-labels]) { display: none !important; } }`}</style>
            <Strip rows={rows} title={STORE_TITLE[branch]} fit={fit} paged />
          </div>,
          document.body,
        )}
    </div>
  );
}
