"use client";

import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { branchesOf, cleanName, groupLines, sheetLines, supplierNote, supplierQty } from "@/utils/orders.utils";
import { PurchaseOrder } from "@/validations/purchase-order.validations";
import LogoImage from "@public/logo.svg";
import Image from "next/image";

const CELL = "border border-neutral-300 px-2 py-1";

/** Numbers end on one vertical line and units start on the next, so a column can be read down. */
function Qty({ text }: { text: string }) {
  const [number, ...unit] = text.split(" ");
  return (
    <span className="flex gap-1.5">
      <b className="w-10 shrink-0 text-right">{number}</b>
      <span>{unit.join(" ")}</span>
    </span>
  );
}

/** The page for the supplier: only what is being ordered, no costs or prices. */
export default function OrderSheet({ order }: { order: PurchaseOrder }) {
  const lines = sheetLines(order.lines);
  const branches = branchesOf(lines);
  const date = order.created_at.slice(0, 10).split("-").reverse().join("/");

  return (
    <article className="rounded-2xl bg-white p-5 text-black print:rounded-none print:p-0">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 border-b border-black pb-2">
        <div className="flex items-center gap-3">
          <Image src={LogoImage} alt="" className="h-12 w-auto" />
          <h2 className="text-lg font-semibold">Pedido {order.ref && `#${order.ref}`}</h2>
        </div>
        <p className="text-sm">
          {order.supplier && <b>{order.supplier} · </b>}
          {date}
        </p>
      </header>

      {!lines.length && <p className="text-sm text-neutral-500">Aún no hay productos con cantidad.</p>}

      {groupLines(lines).map(({ group, lines }) => (
        <section key={group} className="mb-4">
          <h3 className="mb-1 text-sm font-semibold uppercase">{group}</h3>
          <table className="w-full border-collapse text-sm [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
            <thead>
              <tr className="bg-neutral-200 text-xs">
                <th className={`${CELL} text-left font-semibold`}>Producto</th>
                {branches.map((b) => (
                  <th key={b} className={`${CELL} w-32 text-center font-semibold`}>{BUSINESS_BRANCH_MAP[b].title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="break-inside-avoid align-top even:bg-neutral-100">
                  <td className={CELL}>
                    {cleanName(l.description)}
                    {supplierNote(l.note) && <span className="text-xs text-neutral-600"> ({supplierNote(l.note)})</span>}
                  </td>
                  {branches.map((b) => (
                    <td key={b} className={`${CELL} tabular-nums`}><Qty text={l.qty[b] ? supplierQty(l.qty[b]!, l.unit, l.pieces_per_unit) : "—"} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </article>
  );
}
