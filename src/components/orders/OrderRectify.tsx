"use client";

import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { cleanName, diffCount, expectedUnits, lineQty, loadReadiness } from "@/utils/orders.utils";
import { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button, Checkbox, Input } from "@heroui/react";

const day = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

/**
 * Receiving and checking ("rectificar") an order line by line: each line shows what was ordered and a
 * box with what really arrived (already filled with the ordered amount, correct only what differs).
 * "Received" only says we are no longer waiting on the supplier: the rest of the work is ours. Rectifying closes it.
 */
export default function OrderRectify({ order }: { order: PurchaseOrder }) {
  const store = useOrderStore.getState();
  const lines = order.lines.filter((l) => lineQty(l) > 0);
  const checked = lines.filter((l) => l.checked).length;
  const diffs = diffCount(lines);
  const done = order.status === "RECTIFIED";
  const allChecked = lines.length > 0 && checked === lines.length;
  const rectifiedBy = order.rectified_by?.trim() ?? "";

  const patch = (l: OrderLine, change: Partial<OrderLine>) => store.patchLine(l.id, change);
  const setReceived = (l: OrderLine, branch: (typeof BUSINESS_BRANCHES)[number], value: string) => {
    const n = Number(value.replace(",", "."));
    patch(l, { received: { ...l.received, [branch]: Number.isFinite(n) && n >= 0 ? n : 0 }, checked: true });
  };

  // What Toodles can load into ADN's reception note: a code and the pieces that arrived.
  const { ready, problems } = loadReadiness(lines);
  const showReady = order.status !== "SENT";

  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 max-sm:flex-none max-sm:overflow-visible">
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-3">
        <Input
          size="sm"
          label="Rectificó (quien comprobó contra la factura)"
          value={order.rectified_by ?? ""}
          onValueChange={(rectified_by) => store.patchOrder({ rectified_by })}
          isDisabled={done}
        />
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-soft-light">
            {done
              ? `Rectificado por ${order.rectified_by} el ${day(order.rectified_at)}${diffs ? ` · ${diffs} con diferencia` : " · sin diferencias"}`
              : `${checked} de ${lines.length} líneas verificadas${diffs ? ` · ${diffs} con diferencia` : ""}`}
            {order.status === "RECEIVED" && order.received_at && !done ? ` · recibido el ${day(order.received_at)}` : ""}
          </p>
          <div className="ml-auto flex flex-wrap gap-2">
            {!done && (
              <Button size="sm" variant="flat" onPress={() => store.setLines(order.lines.map((l) => (lineQty(l) > 0 && !l.checked ? { ...l, checked: true } : l)))}>
                Todo llegó completo
              </Button>
            )}
            {order.status === "SENT" && (
              <Button size="sm" color="secondary" onPress={() => store.setStatus("RECEIVED")}>
                Marcar como recibido
              </Button>
            )}
            {!done && (
              <Button size="sm" color="success" isDisabled={!allChecked || !rectifiedBy} onPress={() => store.setStatus("RECTIFIED")}>
                Rectificar pedido
              </Button>
            )}
          </div>
        </div>
        {showReady && (
          <div className="rounded-xl bg-light/5 p-3 text-xs">
            <p>
              Listo para cargar en ADN: <b>{ready.length}</b> {ready.length === 1 ? "producto" : "productos"} con su código y sus piezas
              {problems.length > 0 && <span className="text-warning"> · {problems.length} sin poder cargarse</span>}
            </p>
            {problems.length > 0 && (
              <ul className="mt-1 text-soft-light">
                {problems.map((p, i) => (
                  <li key={i}>
                    {p.name} ({BUSINESS_BRANCH_MAP[p.branch].title}): {p.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!done && (!allChecked || !rectifiedBy) && (
          <p className="text-xs text-soft-light">
            Para rectificar: verifica todas las líneas{!rectifiedBy ? " e indica quién rectificó" : ""}.
          </p>
        )}
      </div>

      {lines.map((l) => (
        <div key={l.id} className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-3">
          <div className="flex items-start gap-3">
            <Checkbox
              aria-label="Línea verificada"
              isSelected={!!l.checked}
              onValueChange={(checked) => patch(l, { checked })}
              isDisabled={done}
              className="mt-0.5"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm">{cleanName(l.description) || "Sin descripción"}</p>
              <p className="text-xs text-soft-light">
                {BUSINESS_BRANCHES.flatMap((b) => (l.links[b] ? [l.links[b]!.code] : [])).join(" · ") || "Sin código"}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {BUSINESS_BRANCHES.filter((b) => (l.qty[b] ?? 0) > 0).map((b) => {
                const got = l.received?.[b];
                const pieces = expectedUnits(l, b, true);
                return (
                  <div key={b} className="flex flex-col items-end gap-0.5">
                    <Input
                      size="sm"
                      type="number"
                      min={0}
                      className="w-28"
                      label={`${BUSINESS_BRANCH_MAP[b].title} (pedido ${l.qty[b]} ${l.unit})`}
                      labelPlacement="outside"
                      color={got !== undefined && got !== l.qty[b] ? "warning" : "default"}
                      value={String(got ?? l.qty[b])}
                      onValueChange={(v) => setReceived(l, b, v)}
                      isDisabled={done}
                    />
                    <span className={pieces === null ? "text-[11px] text-warning" : "text-[11px] text-soft-light"}>{pieces === null ? "falta cuántas piezas" : `= ${pieces} piezas`}</span>
                  </div>
                );
              })}
            </div>
          </div>
          {/* The note stays folded until it is needed, so the screen is only the quantities. */}
          <details open={!!l.receipt_note} className="text-xs text-soft-light">
            <summary className="cursor-pointer">Nota</summary>
            <Input
              size="sm"
              className="mt-1"
              aria-label="Nota de la recepción"
              placeholder="Llegó roto, cambió la referencia, llega la próxima semana…"
              value={l.receipt_note ?? ""}
              onValueChange={(receipt_note) => patch(l, { receipt_note })}
              isDisabled={done}
            />
          </details>
        </div>
      ))}
      {!lines.length && <p className="py-10 text-center text-sm text-soft-light">Este pedido no tiene líneas con cantidad.</p>}
    </div>
  );
}
