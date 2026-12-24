"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import InvoiceCard, { OrderProgress, type DoneThere, type InvoiceView } from "@/components/invoices/InvoiceCard";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { linkedTo } from "@/utils/link-index";
import { useParams, useRouter } from "next/navigation";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, type BusinessBranch } from "@/types/businessBranch.types";
import { parseNumber } from "@/utils/number-input";
import { currencyOf, DEFAULT_RATE, invoiceIssues, lineState, otherStoreLines, suggestResolution, supplierGroup, type Twin } from "@/utils/invoice-import";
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

// Every change stays on this device until the server has it, so a network cut or a reload loses nothing.
// ponytail: one copy per invoice, last write wins; compare updated_at if two people ever edit the same invoice.
const PENDING = "invoice_pending_";
const readPending = (id: string): Partial<InvoiceView> | null => {
  try {
    return JSON.parse(localStorage.getItem(PENDING + id) ?? "null");
  } catch {
    return null;
  }
};

export default function FacturasPage() {
  const [invoices, setInvoices] = useState<InvoiceView[] | null>(null);
  const [error, setError] = useState(false);
  const [created, setCreated] = useState<Partial<Record<BusinessBranch, string[]>>>({});
  const [making, setMaking] = useState<string | null>(null);
  const [chosen, setChosen] = useState<TabKey | null>(null);
  const [unsynced, setUnsynced] = useState<string[]>([]); // ids whose last save failed
  const [syncing, setSyncing] = useState(false);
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

  const doneThere = (inv: InvoiceView) => (l: Parameters<typeof otherStoreLines>[0]): DoneThere[] => {
    const here = inv.branch;
    if (!here) return [];
    const there: BusinessBranch = here === "colon" ? "la-fria" : "colon";
    return otherStoreLines(l, here, invoices ?? [], inv.proveedor).map((x) => {
      const list = catalogs[there] ?? [];
      // A product that was new there may be in ADN by now: found by its name.
      const p = x.link ? list.find((y) => y.code === x.link!.code) : list.find((y) => y.name === x.nombre);
      const code = p?.code ?? x.link?.code ?? null;
      const name = p?.name ?? x.link?.name ?? x.nombre!;
      return { key: x.id, store: BUSINESS_BRANCH_MAP[there].title, descripcion: x.descripcion, detalle: `(${x.cantidad ?? "?"} ${x.unidad ?? "und"})`, code, name, isNew: !x.link ? true : created[there] ? created[there]!.includes(x.link.code) : null, price: x.precio_venta ?? p?.price ?? null, here: twin(there, code ?? "", name, here) };
    });
  };

  /** Numbering goes on from one sheet to the next (same store), like on the supplier's paper. */
  const sheetRows = (list: InvoiceView[], n: number) => {
    let count = 0;
    let from = 0;
    const otherRows: { n: number; l: InvoiceView["lineas"][number] }[] = [];
    list.forEach((o, i) => {
      if (o.branch !== list[n].branch) return;
      if (i === n) from = count;
      else o.lineas.forEach((l, j) => otherRows.push({ n: count + j + 1, l }));
      count += o.lineas.length;
    });
    return { from, otherRows };
  };

  const load = () =>
    authFetch("/api/invoice-imports")
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return setError(true);
        const waiting: string[] = [];
        const list = (d.invoices as InvoiceView[]).map((i) => {
          const local = readPending(i.id);
          if (!local) return i;
          const merged = { ...i, ...local };
          latest.current.set(i.id, merged);
          waiting.push(i.id);
          return merged;
        });
        setInvoices(list);
        setCreated(d.created ?? {});
        setUnsynced(waiting);
      })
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
    if (!inv) return true;
    const { branch, proveedor, numero, fecha, total_factura, lineas, tasa } = inv;
    const moneda = currencyOf(inv);
    const res = await authFetch(`/api/invoice-imports/${id}`, { method: "PUT", signal: AbortSignal.timeout(20000), body: JSON.stringify({ branch, proveedor, numero, fecha, total_factura, lineas, moneda, ...(tasa !== undefined ? { tasa } : {}) }) }).catch(() => null);
    if (!res?.ok) {
      setUnsynced((u) => (u.includes(id) ? u : [...u, id]));
      toast.error(`No se pudo guardar ${inv.archivo}. El cambio quedó en este equipo: toca "Sincronizar".`, { id: "invoice-save" });
      return false;
    }
    // A newer change may be waiting: its own save clears the copy.
    if (latest.current.get(id) === inv) {
      localStorage.removeItem(PENDING + id);
      setUnsynced((u) => u.filter((x) => x !== id));
    }
    return true;
  }

  const sync = async () => {
    setSyncing(true);
    const ok = await Promise.all(unsynced.map(save));
    if (ok.every(Boolean)) toast.success("Cambios sincronizados");
    setSyncing(false);
  };

  const change = (next: InvoiceView) => {
    setInvoices((list) => list?.map((i) => (i.id === next.id ? next : i)) ?? null);
    latest.current.set(next.id, next);
    const { branch, proveedor, numero, fecha, total_factura, lineas, tasa, moneda } = next;
    localStorage.setItem(PENDING + next.id, JSON.stringify({ branch, proveedor, numero, fecha, total_factura, lineas, tasa, moneda }));
    clearTimeout(timers.current.get(next.id));
    timers.current.set(next.id, setTimeout(() => save(next.id), SAVE_AFTER_MS));
  };

  const groups = useMemo(() => {
    const map = new Map<string, InvoiceView[]>();
    for (const i of invoices ?? []) map.set(supplierGroup(i.proveedor), [...(map.get(supplierGroup(i.proveedor)) ?? []), i]);
    return [...map].map(([key, list]) => ({ key, list, name: list.find((i) => i.proveedor.trim())?.proveedor ?? "Sin proveedor" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [invoices]);

  // The rate lives in each dollar invoice's header; changing it there changes the supplier's other dollar invoices too (same supplier, same rate).
  const setRate = (list: InvoiceView[], tasa: number | null) => list.filter((i) => currencyOf(i) === "USD").forEach((i) => change({ ...i, tasa }));

  const makeOrder = async (key: string, name: string) => {
    setMaking(key);
    try {
      // What is waiting to be saved must be in the order.
      const waiting = new Set([...timers.current.keys(), ...unsynced]);
      const saved = await Promise.all([...waiting].map((id) => (clearTimeout(timers.current.get(id)), save(id))));
      if (!saved.every(Boolean)) throw new Error("Hay cambios sin sincronizar. Sincroniza antes de crear el pedido.");
      const res = await authFetch("/api/invoice-imports/order", { method: "POST", body: JSON.stringify({ supplier: name.replace(/\(.*?\)/g, "").trim(), group: key, rate: DEFAULT_RATE }) });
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
                        <Button as="div" role="button" size="sm" color="primary" isLoading={making === key} onPress={() => makeOrder(key, name)}>
                          Crear pedido
                        </Button>
                      )}
                    </span>
                  }
                  subtitle={`${list.length} ${list.length === 1 ? "factura" : "facturas"} · ${[...new Set(list.map((i) => (i.branch ? BUSINESS_BRANCH_MAP[i.branch].title : "sin tienda")))].join(" y ")} · ${lines.length} líneas${bad ? ` · ${bad} no ${bad === 1 ? "cuadra" : "cuadran"} con su total` : ""}`}
                  startContent={orderId ? <Chip size="sm" color="success" variant="flat">Pedido creado</Chip> : <Chip size="sm" color={ready ? "success" : "warning"} variant={ready ? "solid" : "flat"}>{pending ? `${pending} por resolver` : noBranch ? "Falta la tienda" : "Todo listo"}</Chip>}
                >
                  <div className="flex flex-col gap-3 pb-3">
                    {[...new Set(list.map((o) => o.branch))].map((b) => (
                      <div key={b ?? "none"} className="flex flex-col gap-3">
                        <OrderProgress sheets={list.filter((o) => o.branch === b)} />
                        {list.map((inv, n) => inv.branch === b && (
                          <InvoiceCard key={inv.id} {...sheetRows(list, n)} doneThere={doneThere(inv)} inv={inv} others={invoices ?? []} suggest={(l) => (inv.branch ? suggestResolution(l, inv.branch, list.filter((o) => o.id !== inv.id), twin) : null)} catalogs={catalogs} onRate={(t) => setRate(list, t)} onChange={change} />
                        ))}
                      </div>
                    ))}
                    <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-layer-3 p-3">
                      {orderId ? (
                        <BranchLink href={`/dashboard/pedidos/${orderId}`} className="text-sm text-primary">
                          Abrir el pedido de {name}
                        </BranchLink>
                      ) : (
                        <>
                          <Button color="primary" isLoading={making === key} isDisabled={noBranch} onPress={() => makeOrder(key, name)}>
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
        {!!unsynced.length && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning/15 p-3 text-sm">
            <span>
              {unsynced.length} {unsynced.length === 1 ? "factura tiene" : "facturas tienen"} cambios guardados solo en este equipo.
            </span>
            <Button size="sm" color="warning" isLoading={syncing} onPress={sync}>
              Sincronizar
            </Button>
          </div>
        )}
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
