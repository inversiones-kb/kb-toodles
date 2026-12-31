"use client";

import { Amount } from "@/components/orders/LineData";
import { Button } from "@heroui/react";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/**
 * The paper's unit price and its row total disagree: she picks one, or types the real cost per unit (pesos).
 * Its card asks nothing else, and the order cannot be made, until she answers.
 */
export default function CostClash({ paper, fromTotal, unit, onPick }: { paper: number; fromTotal: number; unit: string; onPick: (cost: number) => void }) {
  const [other, setOther] = useState<string | null>(null);
  return (
    <div role="alert" className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <IconAlertTriangle size={24} className="mt-0.5 shrink-0 text-orange-400" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-orange-100">El costo no cuadra</p>
          <p className="text-xs text-orange-200/70">
            El papel dice ${money.format(paper)} /{unit}, pero el total da ${money.format(fromTotal)}.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          { value: paper, from: "del papel" },
          { value: fromTotal, from: "del total" },
        ].map((o) => (
          <Button key={o.from} variant="flat" className="h-auto flex-col gap-0 bg-orange-500/20 py-2 text-orange-100" onPress={() => onPick(o.value)}>
            <span className="text-base">${money.format(o.value)}</span>
            <span className="text-xs text-orange-200/70">{o.from}</span>
          </Button>
        ))}
      </div>
      {other === null ? (
        <button type="button" className="cursor-pointer self-center py-1 text-xs text-orange-200/80 underline" onClick={() => setOther("")}>
          Otro costo
        </button>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(other) > 0) onPick(Number(other));
          }}
        >
          <Amount valueIsNumericString autoFocus aria-label={`Costo por ${unit}`} placeholder="Costo" value={other} onValueChange={(v) => setOther(v.value)} classNames={{ input: "max-sm:text-base" }} />
          <Button type="submit" variant="flat" isDisabled={!(Number(other) > 0)}>
            Usar
          </Button>
        </form>
      )}
    </div>
  );
}
