"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import CountLists from "@/components/orders/CountLists";
import { handoff, PickPages } from "@/components/orders/InvoiceScan";
import { SHEET } from "@/components/reception/sheet";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch, BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import useReceptionSignal from "@/hooks/useReceptionSignal";
import { STAGE_STATUS, type Stage } from "@/utils/order-stage";
import {
  OrderStatus,
  PurchaseOrderSummary,
} from "@/validations/purchase-order.validations";
import { Button, Chip, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Modal, ModalContent, Spinner, Tab, Tabs } from "@heroui/react";
import { IconDots, IconInvoice, IconPlus, IconScan } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const formatDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Three tabs by who has to move: her turn, the goods on their way, what she is still building. Finished ones are history (menu). */
const TABS = [
  { key: "todo", title: "Por hacer", statuses: ["COUNTED", "RECTIFIED"] },
  { key: "way", title: "En camino", statuses: ["SENT", "ARRIVED"] },
  { key: "draft", title: "Borradores", statuses: ["DRAFT"] },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/** What a store's stage means for her, on the card. */
const NEXT: Record<Stage, string> = { SENT: "En camino", ARRIVED: "En el depósito", COUNTED: "Por revisar", REVIEWED: "Falta cargar en ADN", LOADED: "Cargado" };

// Each store moves on its own: an order shows in every tab one of its stores is in.
const inTab = (o: PurchaseOrderSummary, key: TabKey) => {
  const statuses: readonly OrderStatus[] = TABS.find((t) => t.key === key)!.statuses;
  return statuses.includes(o.status) || (o.status !== "DRAFT" && Object.values(o.stages ?? {}).some((stage) => statuses.includes(STAGE_STATUS[stage])));
};

/** A reference that is just an invoice number ("7", "FV01-206143"), not words she wrote. */
const isNumber = (ref: string) => /^\S*\d\S*$/.test(ref);

export default function OrdersPage() {
  const router = useBranchRouter();
  const [orders, setOrders] = useState<PurchaseOrderSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [picked, setPicked] = useState<TabKey | null>(null);
  const [creating, setCreating] = useState(false);
  // The tab lives in the address (reload, back); the order's "‹" comes without it, so it is remembered too.
  useEffect(() => {
    const saved = new URLSearchParams(window.location.search).get("tab") ?? sessionStorage.getItem("orders_tab");
    if (TABS.some((t) => t.key === saved)) pick(saved as TabKey);
  }, []);
  const pick = (key: TabKey) => {
    setPicked(key);
    sessionStorage.setItem("orders_tab", key);
    window.history.replaceState(null, "", `?tab=${key}`);
  };
  // The draft that receives what she orders from the inventory (see OrderBar).
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = () =>
    authFetch("/api/orders")
      .then((r) => r.json())
      .then((data) => (data.success ? setOrders(data.orders) : setError(true)))
      .catch(() => setError(true));

  useEffect(() => {
    setActiveId(localStorage.getItem("activeOrderId"));
    load();
  }, []);
  useReceptionSignal([...BUSINESS_BRANCHES], load);

  const [history, setHistory] = useState(false);
  const [search, setSearch] = useState("");
  /** Choosing how the new order starts: built by her, or from a store's invoice. */
  const [adding, setAdding] = useState(false);
  /** The store whose invoice she is choosing; the order is created only once there is something to read. */
  const [invoiceOf, setInvoiceOf] = useState<BusinessBranch | null>(null);
  const createOrder = async (invoice_branch?: BusinessBranch, files?: File[]) => {
    setCreating(true);
    try {
      const data = await authFetch("/api/orders", { method: "POST", body: JSON.stringify({ invoice_branch }) }).then((r) => r.json());
      if (!data.success) throw new Error();
      if (invoice_branch && files) handoff.set(`${data.order.id}:${invoice_branch}`, files);
      router.push(`/dashboard/pedidos/${data.order.id}`);
    } catch {
      toast.error("No se pudo crear el pedido");
      setCreating(false);
    }
  };

  // Until she picks one, it opens where something waits for her.
  const tab = picked ?? (["todo", "way"] as const).find((k) => orders?.some((o) => inTab(o, k))) ?? "draft";
  const shown = orders?.filter((o) => inTab(o, tab)) ?? [];

  const card = (o: PurchaseOrderSummary) => (
            <BranchLink
              key={o.id}
              href={`/dashboard/pedidos/${o.id}`}
              className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-3 transition-colors hover:bg-light/10 sm:flex-row sm:items-center sm:gap-3"
            >
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm">
                  {/* What was bought and from whom; an invoice number identifies nothing by itself. */}
                  {(isNumber(o.ref) ? o.auto_ref : o.ref) || (o.ref ? `#${o.ref}` : o.auto_ref || "Sin referencia")}
                  {o.supplier && <span className="text-soft-light"> · {o.supplier}</span>}
                </p>
                <p className="text-xs text-soft-light">
                  {isNumber(o.ref) && o.auto_ref ? `#${o.ref} · ` : ""}
                  {o.line_count} {o.line_count === 1 ? "línea" : "líneas"} · {formatDate(o.updated_at)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {!!o.diff_count && (
                  <Chip size="sm" color="warning" variant="flat">{o.diff_count} con diferencia</Chip>
                )}
                {o.status !== "DRAFT" &&
                  BUSINESS_BRANCHES.filter((b) => o.stages?.[b]).map((b) => {
                    const stage = o.stages![b]!;
                    return (
                      <Chip key={b} size="sm" variant="flat" color={stage === "COUNTED" || stage === "REVIEWED" ? "warning" : "default"}>
                        {BUSINESS_BRANCH_MAP[b].title}: {NEXT[stage].toLowerCase().replace("adn", "ADN")}
                      </Chip>
                    );
                  })}
                {o.status === "DRAFT" && o.id === activeId && (
                  <Chip size="sm" color="primary" variant="dot">Activo</Chip>
                )}
                {(o.status === "DRAFT" || !o.stages) && o.branches.map((b) => (
                  <Chip key={b} size="sm" variant="flat">{BUSINESS_BRANCH_MAP[b].title}</Chip>
                ))}
              </div>
            </BranchLink>
  );

  // Newest first, except her turn: the one waiting longest on top.
  if (tab === "todo") shown.sort((a, b) => a.created_at.localeCompare(b.created_at));
  // Finished = every store loaded it into ADN.
  const past = (orders ?? []).filter((o) => o.status === "LOADED" && `${o.supplier} ${o.ref}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconInvoice}
          title="Pedidos"
          endContent={
            <Dropdown placement="bottom-end">
              <DropdownTrigger>
                <Button isIconOnly size="sm" variant="flat" aria-label="Más opciones">
                  <IconDots size={18} />
                </Button>
              </DropdownTrigger>
              <DropdownMenu aria-label="Más opciones" onAction={(k) => (k === "history" ? setHistory(true) : router.push(String(k)))}>
                <DropdownItem key="history">Historial</DropdownItem>
                <DropdownItem key="/recepcion">Recibir mercancía</DropdownItem>
                <DropdownItem key="/dashboard/facturas">Facturas de compra</DropdownItem>
              </DropdownMenu>
            </Dropdown>
          }
        />
        <Button color="primary" className="shrink-0 sm:self-end" onPress={() => setAdding(true)} isLoading={creating} startContent={!creating && <IconPlus size={18} />}>
          Nuevo pedido
        </Button>

        <CountLists />

        {adding && (
          <Modal isOpen onClose={() => setAdding(false)} {...SHEET}>
            <ModalContent className="gap-3 p-4">
              <p className="pr-8 text-base">Nuevo pedido</p>
              <Button variant="flat" className="h-12 shrink-0" isDisabled={creating} startContent={<IconPlus size={20} />} onPress={() => createOrder()}>
                Armar pedido
              </Button>
              {BUSINESS_BRANCHES.map((b) => (
                <Button key={b} variant="flat" className="h-12 shrink-0" isDisabled={creating} startContent={<IconScan size={20} />} onPress={() => { setAdding(false); setInvoiceOf(b); }}>
                  Desde factura de {BUSINESS_BRANCH_MAP[b].title}
                </Button>
              ))}
            </ModalContent>
          </Modal>
        )}

        {invoiceOf && (
          <Modal isOpen onClose={() => setInvoiceOf(null)} {...SHEET}>
            <ModalContent className="gap-3 p-4">
              {creating ? <Spinner className="py-6" label="Creando el pedido…" /> : <PickPages onRead={(files) => createOrder(invoiceOf, files)} />}
            </ModalContent>
          </Modal>
        )}

        {history && (
          <Modal isOpen onClose={() => setHistory(false)} scrollBehavior="inside" {...SHEET}>
            <ModalContent className="max-h-[90dvh] gap-3 p-4">
              <p className="pr-8 text-base">Historial</p>
              <Input aria-label="Buscar pedido" placeholder="Buscar por proveedor o referencia" isClearable value={search} onValueChange={setSearch} className="shrink-0" classNames={{ input: "text-base" }} />
              <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
                {past.map(card)}
                {!past.length && <p className="py-6 text-center text-sm text-soft-light">{search ? "Nada con ese nombre." : "Todavía no hay pedidos terminados."}</p>}
              </div>
            </ModalContent>
          </Modal>
        )}

        <Tabs
          fullWidth
          selectedKey={tab}
          onSelectionChange={(k) => pick(k as TabKey)}
          variant="solid"
          size="sm"
          classNames={{ base: "shrink-0", tab: "px-1" }}
        >
          {TABS.map((t) => {
            const n = orders?.filter((o) => inTab(o, t.key)).length;
            return <Tab key={t.key} title={n ? `${t.title} (${n})` : t.title} />;
          })}
        </Tabs>

        <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-2">
          {!orders && !error && <Spinner className="py-10" label="Cargando pedidos…" />}
          {error && <p className="text-sm text-danger">No se pudieron cargar los pedidos.</p>}
          {orders && !shown.length && (
            <p className="py-10 text-center text-sm text-soft-light">
              {tab === "draft" ? "No hay borradores. Escribe una cantidad en el inventario o pulsa «Nuevo pedido»." : "No hay pedidos aquí."}
            </p>
          )}
          {shown.map(card)}
        </div>
      </section>
    </main>
  );
}
