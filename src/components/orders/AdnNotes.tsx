"use client";

import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

export type AdnNote = { number: string; date: string; note: string | null; usd: number; products: number };

/**
 * ADN's reception notes that carry some of this order's products, to find them there: the comment she typed, number,
 * date and total. ADN knows nothing of our orders, so how many of the products each has is what tells them apart.
 */
export default function AdnNotes({ orderId, branch: b, of }: { orderId: string; branch: BusinessBranch; of: number }) {
  // Undefined while ADN answers: it takes a few seconds.
  const [notes, setNotes] = useState<AdnNote[] | null>();
  useEffect(() => {
    authFetch(`/api/orders/${orderId}/receipts?branch=${b}&notes=1`)
      .then((r) => r.json())
      .then((d) => setNotes(d.success ? d.notes : null))
      .catch(() => setNotes(null));
  }, [orderId, b]);
  if (notes === undefined) return <Spinner size="sm" color="default" label="Buscando la nota en ADN…" classNames={{ base: "flex-row justify-start gap-2 py-1", label: "text-xs text-soft-light" }} />;
  // Only a help to find them: the card says what matters without it.
  if (!notes?.length) return <p className="text-xs text-soft-light">{notes ? "No encontré la nota en ADN." : "No pude consultar ADN."}</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-soft-light">Notas de ADN con estos productos</p>
      {notes.map((n) => {
        // She writes who loaded it, then the reference, one per line.
        const said = (n.note ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        return (
          <div key={n.number} className="rounded-xl bg-light/5 px-3 py-2">
            <p className="text-sm">
              {said.at(-1) ?? "Sin comentario"}
              {said.length > 1 && <span className="text-soft-light"> · {said.slice(0, -1).join(" · ")}</span>}
            </p>
            <p className="text-xs text-soft-light">
              Nota {n.number} · {n.date.split("-").reverse().join("/")} · ${money.format(n.usd)} · {n.products} de {of} productos
            </p>
          </div>
        );
      })}
    </div>
  );
}
