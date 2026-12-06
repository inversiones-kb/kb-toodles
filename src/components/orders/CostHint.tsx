"use client";

import { ago, CostSuggestion } from "@/utils/orders.utils";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** "Último: $18.000 por bulto · LUVE · hace 2 sem · Usar": the last cost, one tap to apply. */
export default function CostHint({ s, unit, onUse }: { s: CostSuggestion; unit: string; onUse: () => void }) {
  if (s.cost == null && s.pieces == null) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-soft-light">
      <span>
        Último:{" "}
        {s.cost != null && (
          <b className="font-medium text-light">
            ${money.format(s.cost)} por {unit || "unidad"}
          </b>
        )}
        {s.pieces != null && <> · {s.pieces} piezas</>}
        {s.supplier && <> · {s.supplier}</>}
        {!s.sameSupplier && s.supplier && <span className="text-warning"> (otro proveedor)</span>}
        {" · "}
        {ago(s.at)}
      </span>
      <button type="button" onClick={onUse} className="cursor-pointer rounded-full bg-primary/15 px-2 py-0.5 text-primary hover:bg-primary/25">
        Usar
      </button>
    </p>
  );
}
