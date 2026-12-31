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
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Modal, ModalContent, Spinner, Tab, Tabs } from "@heroui/react";
import { IconCheck, IconDatabaseImport, IconDots, IconEyeCheck, IconInvoice, IconPackage, IconPencil, IconPlus, IconScan, IconTag, IconTags, IconTruckDelivery } from "@tabler/icons-react";
import { timeAmPm } from "@/utils/clock";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const formatDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const dateTime = (iso: string) => `${new Date(iso).toLocaleDateString("es-VE", { timeZone: "America/Caracas", day: "2-digit", month: "2-digit", year: "numeric" })}, ${timeAmPm(iso)}`;

/** Three tabs by who has to move: her turn, the goods on their way, what she is still building. Finished ones are history (menu). */
const TABS = [
  { key: "todo", title: "Por hacer", statuses: ["COUNTED", "RECTIFIED"] },
  { key: "way", title: "En camino", statuses: ["SENT", "ARRIVED"] },
  { key: "draft", title: "Borradores", statuses: ["DRAFT"] },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/** What a store's part of an order waits for. In each tab the orders are grouped by it, each with its own icon and colour. */
const STEPS = {
  review: { tab: "todo", title: "Por revisar", Icon: IconEyeCheck, text: "text-amber-400", tile: "bg-amber-400/15 text-amber-400" },
  adn: { tab: "todo", title: "Cargar en ADN", Icon: IconDatabaseImport, text: "text-violet-400", tile: "bg-violet-400/15 text-violet-400" },
  label: { tab: "todo", title: "Falta imprimir etiquetas", Icon: IconTag, text: "text-sky-400", tile: "bg-sky-400/15 text-sky-400" },
  stick: { tab: "todo", title: "Falta pegar etiquetas", Icon: IconTags, text: "text-orange-300", tile: "bg-orange-300/15 text-orange-300" },
  arrived: { tab: "way", title: "En el depósito, contando", Icon: IconPackage, text: "text-teal-300", tile: "bg-teal-300/15 text-teal-300" },
  sent: { tab: "way", title: "En camino", Icon: IconTruckDelivery, text: "text-soft-light", tile: "bg-light/10 text-soft-light" },
  done: { tab: "", title: "Terminado", Icon: IconCheck, text: "text-success", tile: "bg-success/15 text-success" },
  draft: { tab: "draft", title: "Borrador", Icon: IconPencil, text: "text-soft-light", tile: "bg-light/10 text-soft-light" },
} as const;
type Step = keyof typeof STEPS;

/** The next thing to do in one store. Loaded and labelled can happen in any order: ADN is asked first. */
const stepOf = (stage: Stage, unlabeled: boolean, unstuck = false): Step =>
  stage === "SENT" ? "sent" : stage === "ARRIVED" ? "arrived" : stage === "COUNTED" ? "review" : stage === "REVIEWED" ? "adn" : unlabeled ? "label" : unstuck ? "stick" : "done";

/** The stores of an order that are in that step. Orders older than the stages go by their status. */
const storesIn = (o: PurchaseOrderSummary, step: Step): BusinessBranch[] =>
  o.status === "DRAFT"
    ? []
    : o.stages
      ? BUSINESS_BRANCHES.filter((b) => o.stages![b] && stepOf(o.stages![b]!, !!o.unlabeled?.includes(b), !!o.unstuck?.includes(b)) === step)
      : stepOf((o.status === "RECTIFIED" ? "REVIEWED" : o.status) as Stage, false) === step
        ? o.branches
        : [];

// Each store moves on its own: an order shows in every tab one of its stores is in.
const inTab = (o: PurchaseOrderSummary, key: TabKey) => {
  // Loaded in ADN is not the end of it: its labels are hers to print too.
  if (key === "todo" && (o.unlabeled?.length || o.unstuck?.length)) return true;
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

  /** Its stores are named for the step it is listed under. */
  const card = (o: PurchaseOrderSummary, step: Step, stores: BusinessBranch[]) => {
    const { Icon, tile, text } = STEPS[step];
    const where = (stores.length ? stores : o.branches).map((b) => BUSINESS_BRANCH_MAP[b].title).join(" y ");
    return (
            <BranchLink
              key={o.id}
              href={`/dashboard/pedidos/${o.id}`}
              className="flex shrink-0 items-center gap-3 rounded-2xl bg-layer-3 p-3 transition-colors hover:bg-light/10"
            >
              <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tile}`}>
                <Icon size={20} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm">
                  {/* What was bought and from whom; an invoice number identifies nothing by itself. */}
                  {(isNumber(o.ref) ? o.auto_ref : o.ref) || (o.ref ? `#${o.ref}` : o.auto_ref || "Sin referencia")}
                  {o.supplier && <span className="text-soft-light"> · {o.supplier}</span>}
                </p>
                <p className="text-xs text-soft-light">
                  {isNumber(o.ref) && o.auto_ref ? `#${o.ref} · ` : ""}
                  {o.line_count} {o.line_count === 1 ? "línea" : "líneas"} · {step !== "done" ? formatDate(o.updated_at) : o.done_at ? `Terminado ${dateTime(o.done_at)}` : `Modificado ${dateTime(o.updated_at)}`}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                <span className="text-soft-light">{where}</span>
                {step === "adn" && stores.some((x) => o.unlabeled?.includes(x)) && <span className={STEPS.label.text}>y imprimir etiquetas</span>}
                {!!o.diff_count && <span className={STEPS.review.text}>{o.diff_count} con diferencia</span>}
                {o.status === "DRAFT" && o.id === activeId && <span className={text}>Activo</span>}
              </div>
            </BranchLink>
    );
  };

  /** The tab's orders under the step they wait for; an order with each store in a different one is under both. */
  const groups = (Object.keys(STEPS) as Step[])
    .filter((step) => STEPS[step].tab === tab)
    .map((step) => ({ step, orders: step === "draft" ? shown : shown.filter((o) => storesIn(o, step).length) }))
    .filter((g) => g.orders.length);
  // An order none of the steps claims (no products yet) must not vanish from the list.
  const loose = shown.filter((o) => !groups.some((g) => g.orders.includes(o)));

  // Newest first, except her turn: the one waiting longest on top.
  if (tab === "todo") shown.sort((a, b) => a.created_at.localeCompare(b.created_at));
  // Finished = every store loaded it into ADN and has its labels.
  const past = (orders ?? []).filter((o) => o.status === "LOADED" && !o.unlabeled?.length && !o.unstuck?.length && `${o.supplier} ${o.ref}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (b.done_at ?? b.updated_at).localeCompare(a.done_at ?? a.updated_at));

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
                {past.map((o) => card(o, "done", []))}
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
          {groups.map(({ step, orders: list }) => (
            <div key={step} className="flex shrink-0 flex-col gap-2">
              {step !== "draft" && (
                <h3 className={`flex items-center gap-2 px-1 pt-2 text-sm font-semibold ${STEPS[step].text}`}>
                  {STEPS[step].title}
                  <span className="font-normal text-soft-light">{list.length}</span>
                </h3>
              )}
              {list.map((o) => card(o, step, storesIn(o, step)))}
            </div>
          ))}
          {loose.map((o) => card(o, tab === "way" ? "sent" : "review", []))}
        </div>
      </section>
    </main>
  );
}
