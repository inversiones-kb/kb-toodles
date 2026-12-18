"use client";

import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, type BusinessBranch } from "@/types/businessBranch.types";
import type { Card, ProposalState } from "@/utils/assistant";
import { Button } from "@heroui/react";
import clsx from "clsx";
import { useState } from "react";

type PriceCard = Extract<Card, { type: "precio" }>;
const cop = (n: number) => `$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n)}`;
const title = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;

/** A price change waiting for her: ADN is written only when she taps, and she can take it back. */
export default function PriceProposal({ card, onChange }: { card: PriceCard; onChange?: (id: string, state: ProposalState) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const i = card.item;
  const farOff = card.price > i.from * 1.8 || card.price < i.from / 1.8;

  const send = async (body: object) => {
    setBusy(true);
    setError("");
    try {
      const res = await authFetch("/api/assistant/price", { method: "POST", body: JSON.stringify({ proposalId: card.id, ...body }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message);
      return data;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "No hubo respuesta. Pregunta el precio para ver si cambió.");
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    const data = await send({ action: "apply", price: card.price, targets: [{ branch: i.branch, code: i.code, from: i.from }] });
    if (!data) return;
    const [done] = data.outcome as { price: boolean; name: boolean }[];
    // A price that did not change comes back as an error, so only the name can be left behind.
    onChange?.(card.id, { status: "saved", result: done.name ? "Cambiado" : "Precio cambiado, el nombre no" });
  };

  const undo = async () => {
    const data = await send({ action: "undo" });
    if (!data) return;
    const left = data.left as BusinessBranch[];
    onChange?.(card.id, { status: "undone", result: left.length ? "No pude devolverlo: revísalo en ADN." : "Deshecho: quedó con el precio de antes." });
  };

  const settled = card.status !== undefined;
  return (
    <div className={clsx("flex flex-col rounded-2xl border px-3.5 py-3", settled ? "border-transparent bg-light/[0.04]" : "border-primary/40 bg-light/[0.06]")}>
      <p className="pb-1 text-xs text-soft-light">Cambio de precio · {title(i.branch)}</p>
      <div className={clsx("border-t border-light/[0.06] py-2.5", (card.status === "dismissed" || card.status === "replaced") && "opacity-50")}>
        <p className="text-sm">{i.name}</p>
        {i.newName !== i.name && <p className="text-xs text-soft-light">Quedará: {i.newName}</p>}
        {i.nameNote && <p className="text-xs text-warning">{i.nameNote}</p>}
        <p className="text-lg font-semibold tabular-nums">
          <span className="text-sm font-normal text-soft-light line-through">{cop(i.from)}</span> {cop(card.price)}
        </p>
      </div>

      <div className="flex flex-col gap-2 border-t border-light/[0.06] pt-2.5">
        {card.note && !settled && <p className="text-xs text-soft-light">{card.note}</p>}
        {error && <p className="text-sm text-error">{error}</p>}
        {card.status === "saved" ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-success">{card.result}</p>
            <Button size="sm" variant="flat" isLoading={busy} isDisabled={!onChange} onPress={undo}>
              Deshacer
            </Button>
          </div>
        ) : settled ? (
          <p className="text-xs text-soft-light">{card.status === "undone" ? card.result : card.status === "replaced" ? "Reemplazado por el de abajo." : "Descartado, no se cambió."}</p>
        ) : (
          <>
            {farOff && <p className="text-sm text-warning">Es mucha diferencia con el precio actual. Revisa la cifra.</p>}
            <div className="flex gap-2">
              <Button color="primary" className="flex-1" isLoading={busy} isDisabled={!onChange} onPress={apply}>
                Cambiar en {title(i.branch)}
              </Button>
              <Button variant="flat" isDisabled={!onChange || busy} onPress={() => onChange?.(card.id, { status: "dismissed" })}>
                Descartar
              </Button>
            </div>
            <p className="text-xs text-soft-light">Todavía no cambia. Al tocar, la caja cobra {cop(card.price)}.</p>
          </>
        )}
      </div>
    </div>
  );
}
