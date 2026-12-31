"use client";

import OrderLabels, { print, Stepper } from "@/components/orders/OrderLabels";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import { filterInventory, InventoryProduct } from "@/utils/inventory.utils";
import { PurchaseOrder, PurchaseOrderSummary } from "@/validations/purchase-order.validations";
import { Button, Input, Modal, ModalContent, Spinner } from "@heroui/react";
import { IconPrinter, IconSearch } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

/** One loose product: how many, and print. */
function ProductSheet({ branch, product, onClose }: { branch: BusinessBranch; product: InventoryProduct; onClose: () => void }) {
  const [qty, setQty] = useState(3);
  const [sending, setSending] = useState(false);
  const stock = Math.min(1000, Math.floor(product.stock));
  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="items-center gap-4 p-5">
        <div className="w-full pr-8">
          <p className="font-medium">{product.name}</p>
          <p className="text-sm text-soft-light">{product.code}</p>
        </div>
        <Stepper value={qty} onChange={setQty} />
        <div className="flex flex-wrap justify-center gap-2">
          {[3, 6, 12].map((n) => (
            <Button key={n} size="sm" variant={qty === n ? "solid" : "flat"} onPress={() => setQty(n)}>
              {n}
            </Button>
          ))}
          {stock > 0 && (
            <Button size="sm" variant={qty === stock ? "solid" : "flat"} onPress={() => setQty(stock)}>
              Existencia: {stock}
            </Button>
          )}
        </div>
        <Button
          className={`h-14 w-full text-lg font-semibold ${MAIN_BUTTON}`}
          isDisabled={!qty}
          isLoading={sending}
          startContent={sending ? null : <IconPrinter size={22} />}
          onPress={async () => {
            setSending(true);
            if (await print(branch, [{ code: product.code, name: product.name, qty }])) onClose();
            else setSending(false);
          }}
        >
          Imprimir {qty}
        </Button>
      </ModalContent>
    </Modal>
  );
}

export default function EtiquetasPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const products = snapshot?.products ?? [];
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<InventoryProduct>();
  const [orders, setOrders] = useState<PurchaseOrderSummary[]>();
  const [order, setOrder] = useState<PurchaseOrder>();
  const [opening, setOpening] = useState<string>();

  const open = useCallback(async (id: string) => {
    setOpening(id);
    const data = await authFetch(`/api/orders/${id}`)
      .then((r) => r.json())
      .catch(() => null);
    setOpening(undefined);
    if (data?.success) setOrder(data.order);
    else toast.error("No se pudo abrir el pedido");
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    authFetch("/api/orders")
      .then((r) => r.json())
      .then((data) => setOrders(data.orders ?? []))
      .catch(() => setOrders([]));
  }, []);

  // ponytail: only La Fría's depot has the program; add Colón's address and drop this when it is installed there.
  if (branch !== "la-fria") return <p className="rounded-3xl bg-layer-2 p-5 text-sm text-soft-light">Colón todavía no tiene la impresora configurada.</p>;

  const arrived = orders?.filter((o) => o.branches.includes(branch) && !["DRAFT", "SENT"].includes(o.status)).slice(0, 10);
  const found = search.trim().length > 1 ? filterInventory(products, { search, category: "", maxStock: null }).slice(0, 20) : [];
  const back = () => setOrder(undefined);

  return (
    <div className="h-full overflow-y-auto rounded-3xl bg-layer-2 p-4">
      <div className={`mx-auto flex w-full max-w-2xl flex-col gap-3 ${order ? "h-full min-h-0" : "min-h-full"}`}>
        {order ? (
          <OrderLabels key={order.id} branch={branch} order={order} onBack={back} />
        ) : (
          <>
            <h1 className="text-xl font-semibold">Etiquetas</h1>
            {error && <p className="text-sm text-danger">{error}</p>}
            <Input aria-label="Buscar producto" placeholder="Buscar un producto" size="lg" value={search} onValueChange={setSearch} isClearable startContent={<IconSearch size={20} />} />
            {search.trim().length > 1 ? (
              <>
                {found.map((p) => (
                  <button key={p.code} type="button" onClick={() => setPicked(p)} className="flex shrink-0 items-center gap-3 rounded-2xl bg-light/5 p-3 text-left hover:bg-light/10">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{p.name}</span>
                      <span className="block text-xs text-soft-light">{p.code}</span>
                    </span>
                    <IconPrinter size={20} className="shrink-0 text-soft-light" />
                  </button>
                ))}
                {!found.length && <p className="text-sm text-soft-light">{isLoading ? "Cargando productos…" : "No se encontró."}</p>}
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-soft-light">Pedidos recibidos</p>
                {!arrived && <Spinner size="sm" color="default" className="self-start" />}
                {arrived && !arrived.length && <p className="text-sm text-soft-light">No hay pedidos recibidos.</p>}
                {arrived?.map((o) => (
                  <button key={o.id} type="button" disabled={!!opening} onClick={() => open(o.id)} className="flex shrink-0 items-center gap-3 rounded-2xl bg-light/5 p-3 text-left hover:bg-light/10">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{o.supplier || "Sin proveedor"}</span>
                      <span className="block truncate text-xs text-soft-light">
                        {o.line_count} productos · {new Date(o.created_at).toLocaleDateString("es-VE", { day: "numeric", month: "short" })} · {o.ref || o.auto_ref}
                      </span>
                    </span>
                    {opening === o.id && <Spinner size="sm" color="default" />}
                  </button>
                ))}
              </>
            )}
          </>
        )}
      </div>
      {picked && <ProductSheet key={picked.code} branch={branch} product={picked} onClose={() => setPicked(undefined)} />}
    </div>
  );
}
