"use client";

import type { LineArrival } from "@/lib/order-receipts";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import type { OrderStatus } from "@/validations/purchase-order.validations";
import { Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(n);
const date = (iso: string) => iso.split("-").reverse().join("/");

/**
 * What ADN's reception notes registered for this order. While it is on its way, that tells it arrived;
 * once received or rectified, it tells what is still to be loaded into ADN. It only informs.
 */
export default function OrderReceipts({ orderId, status }: { orderId: string; status: OrderStatus }) {
  const [state, setState] = useState<{ key: string; arrivals?: LineArrival[]; error?: string } | null>(null);
  // Refreshes when the order changes status, not on every keystroke.
  const key = `${orderId}:${status}`;
  useEffect(() => {
    let live = true;
    authFetch(`/api/orders/${orderId}/receipts`)
      .then((r) => r.json())
      .then((d) => live && setState({ key, arrivals: d.success ? d.arrivals : undefined, error: d.success ? undefined : d.message }))
      .catch(() => live && setState({ key, error: "Error de red" }));
    return () => {
      live = false;
    };
  }, [orderId, key]);

  const mine = state?.key === key ? state : null;
  if (!mine) return <Spinner size="sm" label="Revisando las notas de recepción de ADN..." className="self-start" />;
  if (mine.error || !mine.arrivals) return <p className="text-xs text-soft-light">No se pudo revisar ADN: {mine.error}</p>;

  const inWarehouse = status !== "SENT";
  // Complete when ADN got what is expected; without a way to count pieces, any reception counts.
  const done = (a: LineArrival) => (a.ordered !== null ? a.received >= a.ordered : a.received > 0);
  const lines = mine.arrivals.filter((a) => a.ordered !== 0);
  const complete = lines.filter(done).length;
  const pending = lines.filter((a) => !done(a));
  const partial = pending.filter((a) => a.received > 0);

  if (!lines.length) {
    return <p className="rounded-xl bg-light/5 p-3 text-xs text-soft-light">Ningún producto de este pedido está enlazado a un código de ADN: no se puede revisar contra ADN.</p>;
  }

  return (
    <div className="rounded-xl bg-light/5 p-3 text-sm">
      <p>
        {inWarehouse ? "Cargados en ADN" : "ADN registró la llegada de"} <b>{complete}</b> de <b>{lines.length}</b> productos
        {inWarehouse ? "." : " desde que se envió."}
        {pending.length === 0 && (inWarehouse ? " Todo está cargado: no queda nada pendiente." : " Ya puedes marcar el pedido como recibido.")}
      </p>
      {pending.length > 0 && (
        <details className="mt-1 text-xs text-soft-light">
          <summary className="cursor-pointer">
            {inWarehouse ? "Faltan por cargar" : "Faltan"} {pending.length} {partial.length ? `(${partial.length} incompletos)` : ""}
          </summary>
          <ul className="mt-1">
            {pending.map((a) => (
              <li key={`${a.branch}:${a.code}`} className="py-0.5">
                {a.name} · {BUSINESS_BRANCH_MAP[a.branch].title}: {inWarehouse ? "llegaron" : "pedido"} {num(a.qty)} {a.unit}
                {a.received > 0 ? `, ADN registró ${num(a.received)} (${date(a.last_date!)})` : ", sin entrada en ADN"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
