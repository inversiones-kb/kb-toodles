"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import CountLists from "@/components/orders/CountLists";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { STAGE_TITLE } from "@/utils/order-stage";
import {
  ORDER_STATUS_MAP,
  ORDER_STATUSES,
  OrderStatus,
  PurchaseOrderSummary,
} from "@/validations/purchase-order.validations";
import { Button, Chip, Spinner, Tab, Tabs } from "@heroui/react";
import { IconInvoice, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const formatDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export default function OrdersPage() {
  const router = useBranchRouter();
  const [orders, setOrders] = useState<PurchaseOrderSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [status, setStatus] = useState<OrderStatus>("DRAFT");
  const [creating, setCreating] = useState(false);
  // The draft that receives what she orders from the inventory (see OrderBar).
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    setActiveId(localStorage.getItem("activeOrderId"));
    authFetch("/api/orders")
      .then((r) => r.json())
      .then((data) => (data.success ? setOrders(data.orders) : setError(true)))
      .catch(() => setError(true));
  }, []);

  const createOrder = async () => {
    setCreating(true);
    try {
      const data = await authFetch("/api/orders", { method: "POST" }).then((r) => r.json());
      if (!data.success) throw new Error();
      router.push(`/dashboard/pedidos/${data.order.id}`);
    } catch {
      toast.error("No se pudo crear el pedido");
      setCreating(false);
    }
  };

  const shown = orders?.filter((o) => o.status === status) ?? [];

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconInvoice}
          title="Pedidos"
          endContent={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="flat" as={BranchLink} href="/recepcion">
                Recibir mercancía
              </Button>
              <Button size="sm" variant="flat" as={BranchLink} href="/dashboard/facturas">
                Facturas de compra
              </Button>
              <Button size="sm" color="primary" onPress={createOrder} isLoading={creating} startContent={!creating && <IconPlus size={16} />}>
              Nuevo pedido
              </Button>
            </div>
          }
        />

        <CountLists />

        <Tabs
          selectedKey={status}
          onSelectionChange={(k) => setStatus(k as OrderStatus)}
          variant="solid"
          size="sm"
          classNames={{ base: "w-full", tabList: "w-full sm:w-fit", tab: "px-2" }}
        >
          {ORDER_STATUSES.map((s) => (
            <Tab
              key={s}
              title={`${ORDER_STATUS_MAP[s].title}${orders ? ` (${orders.filter((o) => o.status === s).length})` : ""}`}
              className="max-sm:flex-1"
            />
          ))}
        </Tabs>

        <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-2">
          {!orders && !error && <Spinner className="py-10" label="Cargando pedidos…" />}
          {error && <p className="text-sm text-danger">No se pudieron cargar los pedidos.</p>}
          {orders && !shown.length && (
            <p className="py-10 text-center text-sm text-soft-light">
              {status === "DRAFT" ? "No hay borradores. Escribe una cantidad en el inventario o pulsa «Nuevo pedido»." : "No hay pedidos aquí."}
            </p>
          )}
          {shown.map((o) => (
            <BranchLink
              key={o.id}
              href={`/dashboard/pedidos/${o.id}`}
              className="flex items-center gap-3 rounded-2xl bg-layer-3 p-3 transition-colors hover:bg-light/10"
            >
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm">
                  {o.ref ? `#${o.ref}` : "Sin referencia"}
                  {o.supplier && <span className="text-soft-light"> · {o.supplier}</span>}
                </p>
                <p className="text-xs text-soft-light">
                  {o.line_count} {o.line_count === 1 ? "línea" : "líneas"} · {formatDate(o.updated_at)}
                </p>
              </div>
              <div className="flex gap-1">
                {!!o.diff_count && (
                  <Chip size="sm" color="warning" variant="flat">{o.diff_count} con diferencia</Chip>
                )}
                {o.status !== "DRAFT" && o.stages && Object.keys(o.stages).length > 1 &&
                  BUSINESS_BRANCHES.filter((b) => o.stages![b]).map((b) => (
                    <Chip key={b} size="sm" variant="flat">
                      {BUSINESS_BRANCH_MAP[b].title}: {STAGE_TITLE[o.stages![b]!].toLowerCase()}
                    </Chip>
                  ))}
                {o.status === "DRAFT" && o.id === activeId && (
                  <Chip size="sm" color="primary" variant="dot">Activo</Chip>
                )}
                {o.branches.map((b) => (
                  <Chip key={b} size="sm" variant="flat">{BUSINESS_BRANCH_MAP[b].title}</Chip>
                ))}
              </div>
            </BranchLink>
          ))}
        </div>
      </section>
    </main>
  );
}
