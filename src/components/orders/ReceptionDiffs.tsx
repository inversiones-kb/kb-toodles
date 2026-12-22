"use client";

import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { cleanName, costPerPiece, countedUnits, expectedUnits } from "@/utils/orders.utils";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button } from "@heroui/react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(n);
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Per store: what its warehouse counted against what ADN was loaded with, only the lines that differ. */
export function differences(order: PurchaseOrder, branch: BusinessBranch) {
  const rows: { code: string; name: string; loaded: number; counted: number; diff: number; cost: number | null }[] = [];
  let uncounted = 0;
  for (const l of order.lines) {
    if (!(l.qty[branch] ?? 0)) continue;
    if (l.counted?.[branch] === undefined || l.recount?.[branch]) {
      uncounted++;
      continue;
    }
    // Pieces when the unit says how many, else the order unit: the same on both sides.
    const loaded = expectedUnits(l, branch, false) ?? l.qty[branch]!;
    const counted = countedUnits(l, branch)!;
    if (counted === loaded) continue;
    const per = costPerPiece(l);
    rows.push({ code: l.links[branch]?.code ?? "sin código", name: cleanName(l.description || l.links[branch]?.name || ""), loaded, counted, diff: counted - loaded, cost: per != null ? (counted - loaded) * per : null });
  }
  return { rows, uncounted };
}

export default function ReceptionDiffs({ order, only }: { order: PurchaseOrder; only?: BusinessBranch }) {
  const branches = BUSINESS_BRANCHES.filter((b) => order.reception?.[b] && (!only || b === only));
  if (!branches.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {branches.map((b) => {
        const r = order.reception![b]!;
        const { rows, uncounted } = differences(order, b);
        const total = rows.reduce((s, x) => s + (x.cost ?? 0), 0);
        const note = order.adn_loaded?.[b]?.note;
        const copy = async () => {
          await navigator.clipboard.writeText(
            [`${BUSINESS_BRANCH_MAP[b].title} · ${order.supplier}${note ? ` · nota ${note}` : ""}`, "Código\tDescripción\tPedimos\tContaron\tDiferencia", ...rows.map((x) => [x.code, x.name, x.loaded, x.counted, x.diff].join("\t"))].join("\n"),
          );
          toast.success("Diferencias copiadas");
        };
        return (
          <div key={b} className="rounded-2xl bg-layer-3 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1">
                <b>{BUSINESS_BRANCH_MAP[b].title}</b> · diferencias del conteo de {r.by} ({day(r.at)})
                {note && <span className="text-soft-light"> · nota de ADN {note}</span>}
              </p>
              {!!rows.length && <Button size="sm" variant="flat" onPress={copy}>Copiar diferencias</Button>}
            </div>
            {!rows.length && !uncounted && <p className="mt-1 text-xs text-success">Todo coincide con lo pedido.</p>}
            {!!uncounted && <p className="mt-1 text-xs text-warning">{uncounted} producto{uncounted === 1 ? "" : "s"} sin contar o por volver a contar.</p>}
            {!!rows.length && (
              <>
                <ul className="mt-2 flex flex-col divide-y divide-light/10 text-xs">
                  {rows.map((x) => (
                    <li key={x.code + x.name} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1">
                        {x.name} <span className="text-soft-light">{x.code}</span>
                      </span>
                      <span className="text-soft-light">pedimos {num(x.loaded).replace("+", "")} → contaron {num(x.counted).replace("+", "")}</span>
                      <b className={x.diff < 0 ? "text-danger" : "text-success"}>{num(x.diff)}</b>
                      {x.cost !== null && <span className="w-20 text-right text-soft-light">${money.format(Math.abs(x.cost))}</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-soft-light">
                  {rows.length} con diferencia · {total < 0 ? "faltan" : "sobran"} ${money.format(Math.abs(total))} de costo (solo líneas con costo)
                </p>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
