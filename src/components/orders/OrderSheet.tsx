"use client";

import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { branchesOf, cleanName, groupLines, sheetLines } from "@/utils/orders.utils";
import { PurchaseOrder } from "@/validations/purchase-order.validations";

/** The page for the supplier: no costs or prices, with a column to tick off on arrival. */
export default function OrderSheet({ order }: { order: PurchaseOrder }) {
  const lines = sheetLines(order.lines);
  const branches = branchesOf(lines);
  const date = order.created_at.slice(0, 10).split("-").reverse().join("/");

  return (
    <article className="rounded-2xl bg-white p-5 text-black print:rounded-none print:p-0">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 border-b border-black pb-2">
        <h2 className="text-lg font-semibold">Pedido {order.ref && `#${order.ref}`}</h2>
        <p className="text-sm">
          {order.supplier && <b>{order.supplier} · </b>}
          {date}
        </p>
      </header>

      {!lines.length && <p className="text-sm text-neutral-500">Aún no hay productos con cantidad.</p>}

      {groupLines(lines).map(({ group, lines }) => (
        <section key={group} className="mb-4 break-inside-avoid">
          <h3 className="mb-1 text-sm font-semibold uppercase">{group}</h3>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-black text-left text-xs">
                <th className="py-1 font-medium">Producto</th>
                {branches.map((b) => (
                  <th key={b} className="w-20 py-1 text-right font-medium">{BUSINESS_BRANCH_MAP[b].title}</th>
                ))}
                <th className="w-16 py-1 pl-2 font-medium">Unidad</th>
                <th className="w-16 py-1 text-center font-medium">Recibido</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top">
                  <td className="py-1 pr-2">
                    {cleanName(l.description)}
                    {l.note && <span className="text-xs text-neutral-600"> ({l.note})</span>}
                  </td>
                  {branches.map((b) => (
                    <td key={b} className="py-1 text-right tabular-nums">{l.qty[b] ?? ""}</td>
                  ))}
                  <td className="py-1 pl-2">{l.unit}</td>
                  <td className="py-1 text-center">
                    <span className="inline-block h-4 w-12 border border-black align-middle" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </article>
  );
}
