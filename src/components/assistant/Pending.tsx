"use client";

import { signedBs, signedCop, type TodayItem } from "@/utils/today";
import { Button } from "@heroui/react";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import clsx from "clsx";
import Link from "next/link";
import PuntoDayChip from "@/components/registerBalances/PuntoDayChip";
import { useState } from "react";

// What needs attention, as Toodles' opening message: built by the app (/api/today), no model involved.

const TONE = { danger: "bg-error", warning: "bg-warning", default: "bg-light/30" };
const cop = (n: number) => `$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n)}`;
const bs = (n: number) => `Bs ${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n)}`;

export default function Pending({ items }: { items: TodayItem[] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15px]">
        {items.length
          ? `${items.length === 1 ? "Hay una cosa" : `Hay ${items.length} cosas`} por revisar:`
          : "Todo en orden: ayer las cajas cuadraron y ningún pedido necesita atención."}
      </p>
      {items.map((i) => (i.shifts ? <CashCard key={i.id} item={i} /> : <LinkCard key={i.id} item={i} />))}
    </div>
  );
}

const Mismatch = ({ label, diff, detail }: { label: string; diff: string; detail: string }) => (
  <span className="mt-2 block">
    <span className="flex justify-between gap-3 text-sm">
      <span>{label}</span>
      <span className={diff.startsWith("+") ? "text-warning" : "text-error"}>{diff}</span>
    </span>
    <span className="block text-xs text-soft-light">{detail}</span>
  </span>
);

const Summary = ({ item }: { item: TodayItem }) => (
  <>
    <span className={clsx("mt-1.5 h-2 w-2 shrink-0 self-start rounded-full", TONE[item.tone])} />
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{item.title}</span>
      <span className="block whitespace-pre-line text-xs text-soft-light">{item.detail.replaceAll(" · ", "\n")}</span>
    </span>
  </>
);

const LinkCard = ({ item }: { item: TodayItem }) => (
  <Link href={item.href} className="flex items-center gap-3 rounded-2xl bg-light/[0.04] p-3.5 transition-colors hover:bg-light/[0.07]">
    <Summary item={item} />
    <IconChevronRight size={18} className="shrink-0 text-soft-light" />
  </Link>
);

/** A cash line opens in place: who had each register, when, and what does not match. */
function CashCard({ item }: { item: TodayItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl bg-light/[0.04]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-3 p-3.5 text-left">
        <Summary item={item} />
        <IconChevronDown size={18} className={clsx("shrink-0 text-soft-light transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="flex flex-col px-3.5 pb-2">
          {item.shifts!.map((s) => (
            <Link
              key={s.id}
              href={`/${s.branch}/dashboard/cuadre-de-cajas/${s.id}/revision`}
              className="flex items-center gap-3 border-t border-light/[0.06] py-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm">
                  Caja {s.checkout_number} · {s.cashier}
                </span>
                <span className="block text-xs text-soft-light">
                  {s.opened ?? "--"} a {s.closed ?? "sin cerrar"}
                </span>
                {/* Only what is wrong: one line per mismatch, with the two figures under it. */}
                {s.balanced === false && (
                  <Mismatch
                    label="Efectivo"
                    diff={signedCop(s.diff!)}
                    detail={`contado ${cop(s.counted!)} · sistema ${cop(s.system!)}${s.bs_cop > 0 ? ` (incluye ${cop(s.bs_cop)} marcados como Bs en efectivo)` : ""}`}
                  />
                )}
                {s.bank.map((x) => (
                  <Mismatch key={x.label} label={x.label} diff={signedBs(x.diff)} detail={`registrado ${bs(x.own)} · sistema ${bs(x.adn)}`} />
                ))}
                {s.punto_day && (
                  <span className="mt-1 block">
                    <PuntoDayChip day={s.punto_day} compact />
                  </span>
                )}
              </span>
              <IconChevronRight size={18} className="shrink-0 text-soft-light" />
            </Link>
          ))}
          <Button as={Link} href={item.href} size="sm" variant="light">
            Ver todas las cajas de ese día
          </Button>
        </div>
      )}
    </div>
  );
}
