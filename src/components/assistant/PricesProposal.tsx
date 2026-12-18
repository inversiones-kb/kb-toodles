"use client";

import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, type BusinessBranch } from "@/types/businessBranch.types";
import type { Card, ProposalState } from "@/utils/assistant";
import { cleanName } from "@/utils/orders.utils";
import { Button } from "@heroui/react";
import clsx from "clsx";
import { useState } from "react";

type PricesCard = Extract<Card, { type: "precios" }>;
const cop = (n: number) => `$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n)}`;

/** The prices of a received order, all in one card: ADN is written only when she taps once, and she can take it all back. */
export default function PricesProposal({ card, onChange }: { card: PricesCard; onChange?: (id: string, state: ProposalState) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const shown = all ? card.rows : card.rows.slice(0, 5);
  const farOff = card.rows.filter((r) => r.price > r.from * 1.8 || r.price < r.from / 1.8).length;

  const send = async (body: object) => {
    setBusy(true);
    setError("");
    try {
      const res = await authFetch("/api/assistant/price", { method: "POST", body: JSON.stringify({ proposalId: card.id, ...body }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message);
      return data;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "No hubo respuesta. Pregunta los precios para ver si cambiaron.");
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    const data = await send({ action: "apply_batch", items: card.rows.map((r) => ({ branch: r.branch, code: r.code, from: r.from, price: r.price })) });
    if (!data) return;
    const outcome = data.outcome as { price: boolean; name: boolean }[];
    const priced = outcome.filter((o) => o.price).length;
    const noName = outcome.filter((o) => o.price && !o.name).length;
    onChange?.(card.id, {
      status: "saved",
      result: `${priced} de ${outcome.length} precios cambiados${noName ? `, ${noName} sin cambiar el nombre` : ""}${priced < outcome.length ? ". Revisa los que faltan en ADN." : "."}`,
    });
  };

  const undo = async () => {
    const data = await send({ action: "undo" });
    if (!data) return;
    const left = data.left as BusinessBranch[];
    onChange?.(card.id, { status: "undone", result: left.length ? "No pude devolver todos: revísalos en ADN." : "Deshecho: quedaron con los precios de antes." });
  };

  const settled = card.status !== undefined;
  return (
    <div className={clsx("flex flex-col rounded-2xl border px-3.5 py-3", settled ? "border-transparent bg-light/[0.04]" : "border-primary/40 bg-light/[0.06]")}>
      <p className="pb-1 text-xs text-soft-light">Precios del pedido · {card.title}</p>
      <div className={clsx("flex flex-col", (card.status === "dismissed" || card.status === "replaced") && "opacity-50")}>
        {shown.map((r) => (
          <div key={`${r.branch}:${r.code}`} className="border-t border-light/[0.06] py-2">
            <p className="text-sm">
              {cleanName(r.name)} <span className="text-xs text-soft-light">· {BUSINESS_BRANCH_MAP[r.branch].title}</span>
            </p>
            {r.newName !== r.name && <p className="text-xs text-soft-light">Quedará: {cleanName(r.newName)}</p>}
            {r.nameNote && <p className="text-xs text-warning">{r.nameNote}</p>}
            <p className="text-base font-semibold tabular-nums">
              <span className="text-sm font-normal text-soft-light line-through">{cop(r.from)}</span> {cop(r.price)}
            </p>
          </div>
        ))}
        {card.rows.length > 5 && (
          <button type="button" onClick={() => setAll(!all)} className="cursor-pointer self-start py-1 text-xs text-primary">
            {all ? "Ver menos" : `Ver ${card.rows.length - 5} más`}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-light/[0.06] pt-2.5">
        {card.skipped.length > 0 && !settled && (
          <details className="text-xs text-soft-light">
            <summary className="cursor-pointer">No se tocan {card.skipped.length}</summary>
            <ul className="mt-1">
              {card.skipped.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </details>
        )}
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
            {farOff > 0 && (
              <p className="text-sm text-warning">
                {farOff} {farOff === 1 ? "precio difiere" : "precios difieren"} mucho del actual. Revísalos antes de confirmar.
              </p>
            )}
            <div className="flex gap-2">
              <Button color="primary" className="flex-1" isLoading={busy} isDisabled={!onChange} onPress={apply}>
                Cambiar {card.rows.length} {card.rows.length === 1 ? "precio" : "precios"}
              </Button>
              <Button variant="flat" isDisabled={!onChange || busy} onPress={() => onChange?.(card.id, { status: "dismissed" })}>
                Descartar
              </Button>
            </div>
            <p className="text-xs text-soft-light">Todavía no cambia nada. Al tocar, las cajas cobran los precios nuevos.</p>
          </>
        )}
      </div>
    </div>
  );
}
