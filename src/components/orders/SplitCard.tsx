"use client";

import AdnEdit from "@/components/orders/AdnEdit";
import NameSync from "@/components/orders/NameSync";
import QtyFix from "@/components/orders/QtyFix";
import { fixQty } from "@/utils/split-line";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { sayQty } from "@/utils/invoice-match";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { Button } from "@heroui/react";
import { IconX } from "@tabler/icons-react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** One invoice row shared out into several codes: the paper's row once, and under it what each code takes. */
export default function SplitCard({ group, branch: b, inAdn, onPick, onShare, onPrice, onEdited, locked = false }: {
  locked?: boolean;
  group: OrderLine[];
  branch: BusinessBranch;
  inAdn: (code: string) => { name: string; price: number } | undefined;
  onPick: (line: OrderLine) => void;
  onShare: () => void;
  onPrice: () => void;
  onEdited: (code: string, now: { name: string; price: number }) => void;
}) {
  const { total, mix, text } = group[0].split!;
  const { unit, cost } = group[0];
  const sameCost = group.every((l) => l.cost === cost);
  const fix = (qty: number, id?: string) => fixQty(group, b, qty, id).forEach((l) => useOrderStore.getState().patchLine(l.id, { qty: l.qty, split: l.split }));

  return (
    <div className="flex shrink-0 flex-col gap-2 rounded-2xl bg-success/10 p-3 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-x-3">
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm">{text ?? group[0].description}</p>
            <div className="text-xs text-soft-light">
              {/* With each code's quantity told, the total is their sum: it is corrected code by code. */}
              {mix && !locked ? <QtyFix value={total} text={sayQty(total, unit, null)} onSave={(v) => v >= group.length && fix(v)} /> : sayQty(total, unit, null)} en {group.length} códigos
            </div>
            {!!cost && sameCost && (
              <p className="mt-1 text-xs text-soft-light">
                <span className="text-base font-medium text-light">${money.format(cost)}</span> c/{unit || "und"}
              </p>
            )}
            {mix && <p className="text-xs text-warning">Surtido: la cantidad de cada uno la dirá el conteo</p>}
          </div>
          {!locked && (
            <Button isIconOnly size="sm" variant="light" aria-label={`Quitar ${text ?? "esta fila"}`} onPress={() => group.forEach((l) => useOrderStore.getState().removeLine(l.id))}>
              <IconX size={16} />
            </Button>
          )}
        </div>
        {!locked && <Button size="sm" variant="flat" onPress={onShare}>Cambiar el reparto</Button>}
        <Button size="sm" variant="light" className="text-soft-light" onPress={onPrice}>Costo y precio en lote</Button>
      </div>

      <div className="flex flex-col divide-y divide-light/10 rounded-xl bg-light/5 px-3">
        {group.map((l) => {
          const link = l.links[b]!;
          const now = inAdn(link.code);
          return (
            <div key={l.id} className="flex flex-wrap items-center gap-x-2 py-1.5">
              <button type="button" className="min-w-0 flex-1 text-left text-sm" onClick={() => onPick(l)}>
                {now?.name ?? link.name}
                <span className="block text-xs text-soft-light">
                  {link.code}
                  {now?.price ? ` · venta $${money.format(now.price)}` : ""}
                  {!sameCost && l.cost ? ` · costo $${money.format(l.cost)}` : ""}
                </span>
              </button>
              {/* Surtido: the share is made up, so it is not shown. */}
              {!mix && (
                <span className="shrink-0 text-base font-medium tabular-nums">
                  {locked ? money.format(l.qty[b]!) : <QtyFix value={l.qty[b]!} text={money.format(l.qty[b]!)} onSave={(v) => fix(v, l.id)} />}
                </span>
              )}
              {now && (
                <AdnEdit compact key={link.code} branch={b} code={link.code} name={now.name} price={now.price} onDone={(name, price) => {
                  onEdited(link.code, { name, price });
                  useOrderStore.getState().patchLine(l.id, { links: { ...l.links, [b]: { code: link.code, name } }, price });
                }} />
              )}
              <NameSync line={l} branch={b} className="basis-full" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
