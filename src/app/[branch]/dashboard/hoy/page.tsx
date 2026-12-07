"use client";

import PushToggle from "@/components/general/PushToggle";
import CardTitle from "@/components/home/CardTitle";
import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import { signedCop, type TodayItem } from "@/utils/today";
import { Button, Spinner } from "@heroui/react";
import { IconCashRegister, IconChevronDown, IconChevronRight, IconInvoice, IconListCheck, IconSunHigh } from "@tabler/icons-react";
import clsx from "clsx";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

const TONE = { danger: "bg-danger", warning: "bg-warning", default: "bg-light/30" };
const AREAS = [
  { area: "cuadres", title: "Cuadres de caja", Icon: IconCashRegister, empty: "Ayer todo cuadró." },
  { area: "pedidos", title: "Pedidos", Icon: IconInvoice, empty: "Ningún pedido necesita atención." },
] as const;

/** One place with what needs attention, grouped by topic, each line opening where it is solved. */
export default function TodayPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const [state, setState] = useState<{ items?: TodayItem[]; error?: string }>({});

  useEffect(() => {
    let live = true;
    authFetch(`/api/today?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => live && setState(d.success ? { items: d.items } : { error: d.message }))
      .catch(() => live && setState({ error: "Error de red" }));
    return () => {
      live = false;
    };
  }, [branch]);

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle Icon={IconSunHigh} title="Hoy" endContent={<PushToggle />} />
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-4">
          {state.error && <p className="text-sm text-danger">{state.error}</p>}
          {!state.items && !state.error && <Spinner className="py-10" label="Revisando…" />}
          {state.items &&
            AREAS.map(({ area, title, Icon, empty }) => {
              const items = state.items!.filter((i) => i.area === area);
              return (
                <div key={area} className="flex shrink-0 flex-col gap-2">
                  <h3 className="flex items-center gap-2 px-1 text-xs uppercase text-soft-light">
                    <Icon size={16} /> {title}
                  </h3>
                  {!items.length && <p className="rounded-2xl bg-layer-3 p-3 text-sm text-soft-light">{empty}</p>}
                  {items.map((i) => (i.shifts ? <CashCard key={i.id} item={i} /> : <LinkCard key={i.id} item={i} />))}
                </div>
              );
            })}
          {state.items && (
            <Button as={Link} href={`/${branch}/dashboard/por-pedir`} variant="flat" className="shrink-0" startContent={<IconListCheck size={18} />}>
              Ver qué conviene pedir
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}

const cop = (n: number) => `$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n)}`;

const bs = (n: number) => `Bs ${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n)}`;

const Mismatch = ({ label, diff, detail }: { label: string; diff: string; detail: string }) => (
  <span className="mt-2 block">
    <span className="flex justify-between gap-3 text-sm">
      <span>{label}</span>
      <span className="text-danger">{diff}</span>
    </span>
    <span className="block text-xs text-soft-light">{detail}</span>
  </span>
);

const Summary = ({ item }: { item: TodayItem }) => (
  <>
    <span className={clsx("h-2.5 w-2.5 shrink-0 rounded-full", TONE[item.tone])} />
    <span className="min-w-0 flex-1">
      <span className="block text-sm">{item.title}</span>
      <span className="block whitespace-pre-line text-xs text-soft-light">{item.detail.replaceAll(" · ", "\n")}</span>
    </span>
  </>
);

const LinkCard = ({ item }: { item: TodayItem }) => (
  <Link href={item.href} className="flex items-center gap-3 rounded-2xl bg-layer-3 p-3 transition-colors hover:bg-light/10">
    <Summary item={item} />
    <IconChevronRight size={18} className="shrink-0 text-soft-light" />
  </Link>
);

/** A cash line opens in place: who had each register, when, and what does not match. */
function CashCard({ item }: { item: TodayItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl bg-layer-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-3 p-3 text-left">
        <Summary item={item} />
        <IconChevronDown size={18} className={clsx("shrink-0 text-soft-light transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          {item.shifts!.map((s) => (
            <Link
              key={s.id}
              href={`/${s.branch}/dashboard/cuadre-de-cajas/${s.id}/revision`}
              className="flex items-center gap-3 rounded-xl bg-light/5 p-3 transition-colors hover:bg-light/10"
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
                  <Mismatch key={x.label} label={x.label} diff={`${x.diff > 0 ? "+" : "-"}${bs(Math.abs(x.diff))}`} detail={`registrado ${bs(x.own)} · sistema ${bs(x.adn)}`} />
                ))}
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
