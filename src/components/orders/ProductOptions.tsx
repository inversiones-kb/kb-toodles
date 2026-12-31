"use client";

import useInventory from "@/hooks/useInventory";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { familyOptions } from "@/utils/product-match";
import { useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** The products an invoice row can be, for her to tap one. Never chosen for her. */
export default function ProductOptions({ branch, options, ambiguous, onPick, className = "", text, first }: { /** Show only this many, with a way to see the rest. */ first?: number; /** What the row says. */ text: string; className?: string; branch: BusinessBranch; options: { code: string; name: string }[]; ambiguous?: boolean; onPick: (code: string, name: string) => void }) {
  const { snapshot } = useInventory(branch);
  const [all, setAll] = useState(false);
  // Memory's own choices are hers already: shown as they are.
  const shown = ambiguous || !snapshot ? options : familyOptions(text, options, snapshot.products).options;
  return (
    <div className={`grid content-start gap-1 ${className}`}>
      <p className="col-span-full text-xs text-warning">{ambiguous ? "Ese nombre sirve para varios. ¿Cuál es?" : "Sugeridos. ¿Cuál es?"}</p>
      {(first && !all ? shown.slice(0, first) : shown).map((o) => {
        const p = snapshot?.products.find((x) => x.code === o.code);
        return (
          <button key={o.code} type="button" className="w-full rounded-xl bg-light/10 px-3 py-2 text-left text-sm" onClick={() => onPick(o.code, o.name)}>
            {p?.name ?? o.name}
            <span className="block text-xs text-soft-light">
              {o.code}
              {p ? ` · venta $${money.format(p.price)} · existencia ${money.format(p.stock)}` : ""}
            </span>
          </button>
        );
      })}
      {!!first && !all && shown.length > first && (
        <button type="button" className="col-span-full py-1 text-xs text-soft-light underline" onClick={() => setAll(true)}>
          Ver las {shown.length}
        </button>
      )}
    </div>
  );
}
