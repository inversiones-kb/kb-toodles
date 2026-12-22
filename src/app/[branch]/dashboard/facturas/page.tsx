"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import InvoiceCard, { Field, type InvoiceView } from "@/components/invoices/InvoiceCard";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { linkedTo } from "@/utils/link-index";
import { useParams, useRouter } from "next/navigation";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, type BusinessBranch } from "@/types/businessBranch.types";
import { parseNumber } from "@/utils/number-input";
import { DEFAULT_RATE, invoiceIssues, lineState, suggestResolution, supplierGroup, type Twin } from "@/utils/invoice-import";
import { Accordion, AccordionItem, Button, Chip, Spinner, Tab, Tabs } from "@heroui/react";
import { IconFileInvoice } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

type TabKey = "ready" | "todo" | "done";
const TABS: [TabKey, string][] = [
  ["ready", "Listos para crear el pedido"],
  ["todo", "Por terminar"],
  ["done", "Con pedido creado"],
];

const SAVE_AFTER_MS = 0; // each edit commits on blur, so it goes out right away (0 only lets a double commit in the same tick share one save)

export default function FacturasPage() {
  const [invoices, setInvoices] = useState<InvoiceView[] | null>(null);
  const [error, setError] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const [chosen, setChosen] = useState<TabKey | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const latest = useRef(new Map<string, InvoiceView>());

  const router = useRouter();
  const branchParam = useParams().branch as string;
  const links = useProductLinks();
  const invLaFria = useInventory("la-fria");
  const invColon = useInventory("colon");
  const catalogs = useMemo<Partial<Record<BusinessBranch, NonNullable<typeof invLaFria.snapshot>["products"]>>>(
    () => ({ "la-fria": invLaFria.snapshot?.products, colon: invColon.snapshot?.products }),
    [invLaFria.snapshot, invColon.snapshot],
  );

  // The same linked product in the other store: its confirmed link, else the same name there.
  const twin: Twin = (from, code, name, to) => {
    const code2 = links ? linkedTo(links, from, code, to) : undefined;
    const list = catalogs[to] ?? [];
    const hit = code2 ? list.find((p) => p.code === code2) : code2 === undefined ? list.find((p) => p.name === name) : undefined;
    return hit ? { code: hit.code, name: hit.name } : null;
  };

  const load = () =>
    authFetch("/api/invoice-imports")
      .then((r) => r.json())
      .then((d) => (d.success ? setInvoices(d.invoices) : setError(true)))
      .catch(() => setError(true));
  useEffect(() => {
    load();
    // Whatever is waiting for its pause goes out when she leaves.
    const pending = timers.current;
    return () => pending.forEach((t, id) => (clearTimeout(t), void save(id)));
  }, []);

  async function save(id: string) {
    timers.current.delete(id);
    const inv = latest.current.get(id);
    if (!inv) return;
    const { branch, proveedor, numero, fecha, total_factura, lineas, tasa } = inv;
    const res = await authFetch(`/api/invoice-imports/${id}`, { method: "PUT", body: JSON.stringify({ branch, proveedor, numero, fecha, total_factura, lineas, ...(tasa !== undefined ? { tasa } : {}) }) }).catch(() => null);
    if (!res?.ok) toast.error(`No se pudo guardar ${inv.archivo}. Vuelve a intentar el cambio.`);
  }

  const change = (next: InvoiceView) => {
    setInvoices((list) => list?.map((i) => (i.id === next.id ? next : i)) ?? null);
    latest.current.set(next.id, next);
    clearTimeout(timers.current.get(next.id));
    timers.current.set(next.id, setTimeout(() => save(next.id), SAVE_AFTER_MS));
  };

  const groups = useMemo(() => {
    const map = new Map<string, InvoiceView[]>();
    for (const i of invoices ?? []) map.set(supplierGroup(i.proveedor), [...(map.get(supplierGroup(i.proveedor)) ?? []), i]);
    return [...map].map(([key, list]) => ({ key, list, name: list.find((i) => i.proveedor.trim())?.proveedor ?? "Sin proveedor" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [invoices]);

  const rateOf = (list: InvoiceView[]) => (list[0]?.tasa === undefined ? DEFAULT_RATE : list[0].tasa);
  const setRate = (list: InvoiceView[], tasa: number | null) => list.forEach((i) => change({ ...i, tasa }));

  const makeOrder = async (key: string, name: string, rate: number | null) => {
    setMaking(key);
    try {
      // What is waiting to be saved must be in the order.
      await Promise.all([...timers.current.keys()].map((id) => (clearTimeout(timers.current.get(id)), save(id))));
      const res = await authFetch("/api/invoice-imports/order", { method: "POST", body: JSON.stringify({ supplier: name.replace(/\(.*?\)/g, "").trim(), group: key, rate }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudo crear el pedido");
      toast.success(`Pedido creado con ${data.lines} líneas`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMaking(null);
    }
  };

  const state = (g: (typeof groups)[number]) => {
    const orderId = g.list.find((i) => i.order_id)?.order_id;
    return orderId ? "done" : g.list.some((i) => !i.branch) || g.list.flatMap((i) => i.lineas).some((l) => lineState(l) !== "done") ? "todo" : "ready";
  };
  const sections = { ready: groups.filter((g) => state(g) === "ready"), todo: groups.filter((g) => state(g) === "todo"), done: groups.filter((g) => state(g) === "done") };

  const tab = chosen ?? (sections.ready.length ? "ready" : sections.todo.length ? "todo" : "done");
  const setTab = setChosen;

  const item = ({ key, list, name }: (typeof groups)[number]) => {
              const lines = list.flatMap((i) => i.lineas);
              const pending = lines.filter((l) => lineState(l) !== "done").length;
              const bad = list.filter((i) => invoiceIssues(i).length).length;
              const noBranch = list.some((i) => !i.branch);
              const orderId = list.find((i) => i.order_id)?.order_id;
              // Ready = every line has its product and every invoice its store; a total that does not add up only warns.
              const ready = !orderId && !pending && !noBranch;
              const short = name.replace(/\(.*?\)/g, "").trim();
              return (
                <AccordionItem
                  key={key}
                  aria-label={name}
                  title={
                    <span className="flex flex-wrap items-center gap-3">
                      {name}
                      {orderId && (
                        <Button as="div" role="link" size="sm" variant="flat" color="success" onPress={() => router.push(`/${branchParam}/dashboard/pedidos/${orderId}`)}>
                          Ver pedido
                        </Button>
                      )}
                      {ready && (
                        <Button as="div" role="button" size="sm" color="primary" isLoading={making === key} onPress={() => makeOrder(key, name, rateOf(list))}>
                          Crear pedido
                        </Button>
                      )}
                    </span>
                  }
                  subtitle={`${list.length} ${list.length === 1 ? "factura" : "facturas"} · ${[...new Set(list.map((i) => (i.branch ? BUSINESS_BRANCH_MAP[i.branch].title : "sin tienda")))].join(" y ")} · ${lines.length} líneas${bad ? ` · ${bad} no ${bad === 1 ? "cuadra" : "cuadran"} con su total` : ""}`}
                  startContent={orderId ? <Chip size="sm" color="success" variant="flat">Pedido creado</Chip> : <Chip size="sm" color={ready ? "success" : "warning"} variant={ready ? "solid" : "flat"}>{pending ? `${pending} por resolver` : noBranch ? "Falta la tienda" : "Todo listo"}</Chip>}
                >
                  <div className="flex flex-col gap-3 pb-3">
                    <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-layer-3 p-3">
                      <Field label="Pesos por dólar de este proveedor" number className="w-52" value={rateOf(list)} hint={orderId ? "El pedido ya está creado: cambiarlo no lo modifica." : "Se usa para los pesos de referencia y para el costo del pedido."} onCommit={(v) => setRate(list, parseNumber(v))} />
                    </div>
                    {list.map((inv) => (
                      <InvoiceCard key={inv.id} inv={inv} others={invoices ?? []} suggest={(l) => (inv.branch ? suggestResolution(l, inv.branch, list.filter((o) => o.id !== inv.id), twin) : null)} catalogs={catalogs} rate={rateOf(list)} onChange={change} />
                    ))}
                    <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-layer-3 p-3">
                      {orderId ? (
                        <BranchLink href={`/dashboard/pedidos/${orderId}`} className="text-sm text-primary">
                          Abrir el pedido de {name}
                        </BranchLink>
                      ) : (
                        <>
                          <Button color="primary" isLoading={making === key} isDisabled={noBranch} onPress={() => makeOrder(key, name, rateOf(list))}>
                            Crear pedido de {short}
                          </Button>
                          <p className="basis-full text-xs text-soft-light">
                            {noBranch ? "Falta elegir la tienda de alguna factura." : pending ? `Quedan ${pending} líneas sin resolver: pasan al pedido sin vincular.` : "Todo resuelto."} Queda como pedido recibido, con la cantidad de cada tienda en la misma línea.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </AccordionItem>
              );
  };

  return (
    <main className="flex h-full gap-5">
      <section className="flex h-full min-h-0 w-full flex-col gap-3 rounded-3xl bg-layer-2 p-3">
        <CardTitle Icon={IconFileInvoice} title="Facturas de compra" />
        <p className="text-xs text-soft-light">Un pedido por proveedor, con las dos tiendas. Revisa lo que el modelo leyó, vincula cada línea con su producto o márcala como nueva, y crea el pedido.</p>
        <div className="min-h-0 flex-1 overflow-auto">
          {!invoices && !error && <Spinner className="py-10" label="Cargando facturas…" />}
          {error && <p className="text-sm text-danger">No se pudieron cargar las facturas.</p>}
          {invoices && !groups.length && <p className="py-10 text-center text-sm text-soft-light">No hay facturas importadas.</p>}
          {!!groups.length && (
            <Tabs aria-label="Estado de las facturas" selectedKey={tab} onSelectionChange={(k) => setTab(k as TabKey)} className="mb-2" variant="underlined">
              {TABS.map(([k, title]) => (
                <Tab key={k} title={`${title} · ${sections[k].length}`}>
                  {sections[k].length ? (
                    <Accordion selectionMode="multiple" variant="splitted">
                      {sections[k].map(item)}
                    </Accordion>
                  ) : (
                    <p className="py-8 text-center text-sm text-soft-light">No hay proveedores aquí.</p>
                  )}
                </Tab>
              ))}
            </Tabs>
          )}
        </div>
      </section>
    </main>
  );
}
