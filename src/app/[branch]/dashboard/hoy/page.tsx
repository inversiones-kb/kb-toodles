"use client";

import PushToggle from "@/components/general/PushToggle";
import CardTitle from "@/components/home/CardTitle";
import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import type { TodayItem } from "@/utils/today";
import { Button, Spinner } from "@heroui/react";
import { IconCashRegister, IconChevronRight, IconInvoice, IconListCheck, IconSunHigh } from "@tabler/icons-react";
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
                  {items.map((i) => (
                    <Link key={i.id} href={i.href} className="flex items-center gap-3 rounded-2xl bg-layer-3 p-3 transition-colors hover:bg-light/10">
                      <span className={clsx("h-2.5 w-2.5 shrink-0 rounded-full", TONE[i.tone])} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm">{i.title}</span>
                        <span className="block text-xs text-soft-light">{i.detail}</span>
                      </span>
                      <IconChevronRight size={18} className="shrink-0 text-soft-light" />
                    </Link>
                  ))}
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
