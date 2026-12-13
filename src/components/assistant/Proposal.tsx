"use client";

import BranchLink from "@/components/general/BranchLink";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import type { Card, ProposalState } from "@/utils/assistant";
import { Button } from "@heroui/react";
import { IconCheck } from "@tabler/icons-react";
import clsx from "clsx";
import { useState } from "react";

type ProposalCard = Extract<Card, { type: "propuesta" }>;
const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n);
const UNITS: Record<string, [string, string]> = {
  doc: ["docena", "docenas"], und: ["pieza", "piezas"], paq: ["paquete", "paquetes"], bulto: ["bulto", "bultos"],
  caja: ["caja", "cajas"], resma: ["resma", "resmas"], rollo: ["rollo", "rollos"], par: ["par", "pares"], millar: ["millar", "millares"],
};
const unitName = (unit: string, qty: number) => UNITS[unit]?.[qty === 1 ? 0 : 1] ?? unit;

/** A change to a draft order, waiting for her: nothing is saved until she taps. */
export default function Proposal({ card, onChange }: { card: ProposalCard; onChange?: (id: string, state: ProposalState) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      // The order may be open in the editor: save what is pending there first, and reload it afterwards.
      const open = () => useOrderStore.getState().order?.id === card.orderId;
      if (open()) await useOrderStore.getState().flush();
      const { id: proposalId, orderId, supplier, changes } = card;
      const res = await authFetch("/api/assistant/apply", { method: "POST", body: JSON.stringify({ proposalId, orderId, supplier, changes }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message);
      if (open()) useOrderStore.setState({ order: null });
      onChange?.(card.id, { status: "saved", savedId: data.orderId });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "No se pudo guardar. Revisa la conexión.");
    }
    setSaving(false);
  };

  const settled = card.status !== undefined;
  return (
    <div className={clsx("flex flex-col rounded-2xl border px-3.5 py-3", settled ? "border-transparent bg-light/[0.04]" : "border-primary/40 bg-light/[0.06]")}>
      <p className="pb-1 text-xs text-soft-light">
        {card.orderId ? `Cambio en el borrador ${card.title}` : "Borrador nuevo"}
        {card.supplier && ` · proveedor ${card.supplier}`}
      </p>
      <div className={clsx(card.status === "dismissed" || card.status === "replaced" ? "opacity-50" : "")}>
        {card.rows.map((r, i) => (
          <div key={i} className="border-t border-light/[0.06] py-2.5">
            <p className="text-sm">{r.name}</p>
            <p className="text-xs text-soft-light">{BUSINESS_BRANCH_MAP[r.branch].title}</p>
            {r.newCode && <p className="text-xs text-warning">Producto nuevo · código {r.newCode} (se reserva al confirmar)</p>}
            {r.removed ? (
              <p className="text-base font-semibold text-error">
                Se quita ({num(r.before!.qty)} {unitName(r.before!.unit, r.before!.qty)})
              </p>
            ) : (
              <>
                <p className="text-lg font-semibold tabular-nums">
                  {num(r.qty!)} {unitName(r.unit!, r.qty!)}
                  {r.pieces != null && r.unit !== "und" && <span className="text-sm font-normal text-light/85"> = {num(r.pieces)} piezas</span>}
                </p>
                {r.before && (r.before.qty !== r.qty || r.before.unit !== r.unit) && (
                  <p className="text-xs text-warning">
                    Antes: {num(r.before.qty)} {unitName(r.before.unit, r.before.qty)}
                  </p>
                )}
                {r.cost != null ? (
                  <p className="text-sm tabular-nums text-light/85">
                    ${num(r.cost)} por {unitName(r.unit!, 1)}
                    {r.pieces != null && r.unit !== "und" && r.qty! > 0 && ` · $${num(Math.round((r.cost * r.qty!) / r.pieces))} por pieza`}
                    {` · $${num(r.cost * r.qty!)} en total`}
                  </p>
                ) : (
                  <p className="text-xs text-soft-light">Sin costo{r.lastCost != null && ` (la última vez: $${num(r.lastCost)})`}</p>
                )}
              </>
            )}
          </div>
        ))}
      </div>

      {card.status === "saved" ? (
        <p className="flex items-center justify-between gap-3 border-t border-light/[0.06] pt-2.5 text-sm">
          <span className="flex items-center gap-1.5 text-success">
            <IconCheck size={16} /> Guardado como borrador
          </span>
          <BranchLink href={`/dashboard/pedidos/${card.savedId}`} className="text-primary">
            Abrir pedido
          </BranchLink>
        </p>
      ) : settled ? (
        <p className="border-t border-light/[0.06] pt-2.5 text-xs text-soft-light">{card.status === "replaced" ? "Reemplazado por el de abajo." : "Descartado, no se guardó."}</p>
      ) : (
        <div className="flex flex-col gap-2 border-t border-light/[0.06] pt-2.5">
          {error && <p className="text-sm text-error">{error}</p>}
          <div className="flex gap-2">
            <Button color="primary" className="flex-1" isLoading={saving} isDisabled={!onChange} onPress={save}>
              {card.orderId ? "Guardar cambio" : "Guardar borrador"}
            </Button>
            <Button variant="flat" isDisabled={!onChange || saving} onPress={() => onChange?.(card.id, { status: "dismissed" })}>
              Descartar
            </Button>
          </div>
          <p className="text-xs text-soft-light">Todavía no se ha guardado. No se envía nada al proveedor.</p>
        </div>
      )}
    </div>
  );
}
