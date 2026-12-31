"use client";

import { print, PrinterDot, Stepper, usePrinter } from "@/components/orders/OrderLabels";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { BusinessBranch, BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { linkedTo } from "@/utils/link-index";
import { Button, Skeleton } from "@heroui/react";
import { IconPrinter } from "@tabler/icons-react";
import { useEffect, useState } from "react";

type Product = { code: string; name: string; stock: number };

/** The labels of one product, in one or both stores. It opens in place, inside the product's own window. */
export default function ProductLabels({ branch, product }: { branch: BusinessBranch; product: Product }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="flat" className="h-11 w-full shrink-0 basis-auto" startContent={<IconPrinter size={18} />} onPress={() => setOpen(true)}>
        Imprimir etiquetas
      </Button>
    );
  return <Panel branch={branch} product={product} onClose={() => setOpen(false)} />;
}

function Panel({ branch, product, onClose }: { branch: BusinessBranch; product: Product; onClose: () => void }) {
  const other: BusinessBranch = branch === "colon" ? "la-fria" : "colon";
  const links = useProductLinks();
  const { snapshot, error, refresh } = useInventory(other);
  useEffect(() => {
    refresh();
  }, [refresh]);
  // The same product there: her confirmed relation first, else the identical name.
  const linked = links ? linkedTo(links, branch, product.code, other) : undefined;
  const loading = !error && (!links || !snapshot);
  const twin = loading || linked === null ? undefined : snapshot?.products.find((p) => (linked ? p.code === linked : p.name === product.name));
  // This store's labels are the usual case; the other one is one tap away.
  const [qty, setQty] = useState<Record<BusinessBranch, number>>({ "la-fria": 0, colon: 0, [branch]: 3 });
  const printers = { "la-fria": usePrinter("la-fria"), colon: usePrinter("colon") };
  const [sending, setSending] = useState(false);
  const rows: { store: BusinessBranch; item: Product | undefined }[] = [
    { store: branch, item: product },
    { store: other, item: twin },
  ];
  const todo = rows.flatMap((r) => (r.item && qty[r.store] > 0 && printers[r.store].state !== "down" ? [{ store: r.store, item: r.item }] : []));
  const total = todo.reduce((n, r) => n + qty[r.store], 0);
  const set = (store: BusinessBranch, n: number) => setQty((q) => ({ ...q, [store]: n }));

  const send = async () => {
    setSending(true);
    const sent = await Promise.all(todo.map((r) => print(r.store, [{ code: r.item.code, name: r.item.name, qty: qty[r.store] }])));
    setSending(false);
    if (sent.every(Boolean)) return onClose();
    // What did come out is not sent again on the next tap.
    todo.forEach((r, i) => sent[i] && set(r.store, 0));
  };

  return (
    <div className="flex w-full shrink-0 flex-col gap-2 rounded-xl bg-light/5 p-2">
      {rows.map(({ store, item }) => {
        const stock = item ? Math.min(1000, Math.floor(item.stock)) : 0;
        const waiting = store === other && loading;
        return (
          // The other store keeps its place from the start: nothing below jumps when its product arrives.
          <div key={store} className={`flex min-h-32 flex-col gap-2 rounded-xl p-3 ${item && qty[store] ? "bg-light/10" : "bg-light/5"}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{BUSINESS_BRANCH_MAP[store].title}</p>
              <PrinterDot {...printers[store]} />
            </div>
            {waiting ? (
              <>
                <Skeleton className="h-4 w-40 rounded-md" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </>
            ) : item ? (
              <>
                <p className="truncate text-xs text-soft-light">
                  {item.code}
                  {item.name !== product.name && ` · ${item.name}`}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Stepper value={qty[store]} onChange={(n) => set(store, n)} />
                  <div className="flex gap-2">
                    {!qty[store] && (
                      <Button size="sm" variant="flat" onPress={() => set(store, 3)}>
                        Añadir 3
                      </Button>
                    )}
                    {stock > 0 && (
                      <Button size="sm" variant={qty[store] === stock ? "solid" : "flat"} onPress={() => set(store, stock)}>
                        Existencia: {stock}
                      </Button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="flex flex-1 items-center justify-center text-center text-xs text-soft-light">{error ? "No se pudo consultar esta tienda." : "No está relacionado con un producto de esta tienda."}</p>
            )}
          </div>
        );
      })}
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <Button variant="flat" className="h-12" onPress={onClose}>
          Cancelar
        </Button>
        <Button className={`h-12 font-semibold ${MAIN_BUTTON}`} isDisabled={!total} isLoading={sending} onPress={send}>
          {todo.length === 2 ? `Imprimir en las dos (${total})` : todo.length ? `Imprimir ${total} en ${BUSINESS_BRANCH_MAP[todo[0].store].title}` : "Imprimir"}
        </Button>
      </div>
    </div>
  );
}
