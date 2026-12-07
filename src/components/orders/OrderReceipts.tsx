"use client";

import type { LineArrival } from "@/lib/order-receipts";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(n);
const date = (iso: string) => iso.split("-").reverse().join("/");

/**
 * For a sent order: which products ADN's reception notes already registered since it was sent.
 * It only informs; marking the order as received stays with whoever checks the goods.
 */
export default function OrderReceipts({ orderId }: { orderId: string }) {
  const [state, setState] = useState<{ id: string; arrivals?: LineArrival[]; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    authFetch(`/api/orders/${orderId}/receipts`)
      .then((r) => r.json())
      .then((d) => live && setState({ id: orderId, arrivals: d.success ? d.arrivals : undefined, error: d.success ? undefined : d.message }))
      .catch(() => live && setState({ id: orderId, error: "Error de red" }));
    return () => {
      live = false;
    };
  }, [orderId]);

  const mine = state?.id === orderId ? state : null;
  if (!mine) return <Spinner size="sm" label="Revisando las notas de recepción de ADN..." className="self-start" />;
  if (mine.error || !mine.arrivals) return <p className="text-xs text-soft-light">No se pudo revisar ADN: {mine.error}</p>;

  const lines = mine.arrivals;
  // Complete when ADN got what was ordered; without a way to count pieces, any reception counts as arrived.
  const done = (a: LineArrival) => (a.ordered !== null ? a.received >= a.ordered : a.received > 0);
  const complete = lines.filter(done).length;
  const pending = lines.filter((a) => !done(a));
  const partial = pending.filter((a) => a.received > 0);

  return (
    <div className="rounded-xl bg-light/5 p-3 text-sm">
      <p>
        ADN registró la llegada de <b>{complete}</b> de <b>{lines.length}</b> productos desde que se envió.
        {pending.length === 0 && " Ya puedes marcar el pedido como recibido."}
      </p>
      {pending.length > 0 && (
        <details className="mt-1 text-xs text-soft-light">
          <summary className="cursor-pointer">
            Faltan {pending.length} {partial.length ? `(${partial.length} llegaron incompletos)` : ""}
          </summary>
          <ul className="mt-1">
            {pending.map((a) => (
              <li key={`${a.branch}:${a.code}`} className="py-0.5">
                {a.name} · {BUSINESS_BRANCH_MAP[a.branch].title}: pedido {num(a.qty)} {a.unit}
                {a.received > 0 ? `, llegaron ${num(a.received)} (${date(a.last_date!)})` : ", sin entrada"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
