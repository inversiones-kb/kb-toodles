"use client";

import { CodeSheet } from "@/components/orders/LineData";
import Photo from "@/components/reception/Photo";
import { SHEET } from "@/components/reception/sheet";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { canonicalUnit, cleanName, piecesPerUnit } from "@/utils/orders.utils";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Autocomplete, AutocompleteItem, Button, Modal, ModalContent } from "@heroui/react";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

const onStore = (order: PurchaseOrder, b: BusinessBranch) => order.lines.filter((l) => (l.qty[b] ?? 0) > 0);

/** Takes a found line out of the order; `resolved` tells the server not to bring it back. */
function settle(id: string, lines: OrderLine[]) {
  const store = useOrderStore.getState();
  store.patchOrder({ resolved: [...(store.order?.resolved ?? []), id] });
  store.setLines(lines.filter((l) => l.id !== id));
}

/** It was a product of the order under another name: its pieces add up there, and she checks that one again. */
function merge(found: OrderLine, into: OrderLine, b: BusinessBranch) {
  const per = piecesPerUnit(into) ?? (canonicalUnit(into.unit) === "und" ? 1 : null) ?? 1;
  const units = (found.counted?.[b] ?? 0) as number;
  const before = into.received?.[b] ?? into.counted?.[b] ?? 0;
  const lines = useOrderStore.getState().order!.lines;
  settle(
    found.id,
    lines.map((l) => (l.id === into.id ? { ...l, merged: { ...l.merged, [b]: (l.merged?.[b] ?? 0) + units / per }, was: { ...l.was, [b]: found.description }, received: { ...l.received, [b]: before + units / per }, verified: { ...l.verified, [b]: false }, recount: { ...l.recount, [b]: false } } : l)),
  );
  toast.success(`Sumado a ${cleanName(into.description)}`);
}

/** What the employee found that was not on the list: she says which product it is before finishing the review. */
export default function FoundProducts({ order, branch: b, photos }: { order: PurchaseOrder; branch: BusinessBranch; photos: Record<string, Partial<Record<BusinessBranch, string>>> }) {
  const found = onStore(order, b).filter((l) => l.found?.[b]);
  const listed = onStore(order, b).filter((l) => !l.found?.[b]);
  const [picking, setPicking] = useState<OrderLine | null>(null);
  const [coding, setCoding] = useState<OrderLine | null>(null);

  const asProduct = (line: OrderLine, code: string, name: string, fresh: boolean, price?: number) => {
    const same = listed.find((l) => l.links[b]?.code === code);
    if (same) return merge(line, same, b);
    useOrderStore.getState().patchLine(line.id, { description: name, links: { ...line.links, [b]: { code, name } }, is_new: { ...line.is_new, [b]: fresh }, found: { ...line.found, [b]: false }, was: { ...line.was, [b]: line.description }, ...(price ? { price } : {}) });
  };

  if (!found.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="px-1 text-sm text-warning">Encontrado en el depósito ({found.length})</p>
      {found.map((l) => (
        <div key={l.id} className="flex flex-col gap-2 rounded-2xl bg-warning/10 p-2">
          <div className="flex items-center gap-3">
            {photos[l.id]?.[b] ? <Photo src={photos[l.id][b]!} className="h-16 w-[3.2rem] shrink-0 rounded-lg" /> : <span className="h-16 w-[3.2rem] shrink-0 rounded-lg bg-light/5" />}
            <p className="min-w-0 flex-1 text-sm leading-snug">{l.description}</p>
            <b className="shrink-0 text-xl">{l.counted?.[b] ?? "?"}</b>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="flat" onPress={() => setPicking(l)}>Es uno del pedido</Button>
            <Button size="sm" variant="flat" onPress={() => setCoding(l)}>Es otro producto</Button>
          </div>
          <Button size="sm" variant="light" className="self-center" onPress={() => settle(l.id, useOrderStore.getState().order!.lines)}>Quitar, fue un error</Button>
        </div>
      ))}

      {picking && (
        <Modal isOpen onClose={() => setPicking(null)} {...SHEET}>
          <ModalContent className="gap-3 p-4">
            <p className="pr-8 text-base">¿Cuál del pedido es?</p>
            <Autocomplete aria-label="Producto del pedido" placeholder="Buscar producto" defaultItems={listed.map((l) => ({ id: l.id, name: l.links[b]?.name ?? l.description }))}
              onSelectionChange={(k) => {
                const into = listed.find((l) => l.id === k);
                if (!into) return;
                merge(picking, into, b);
                setPicking(null);
              }}>
              {(o) => <AutocompleteItem key={o.id}>{o.name}</AutocompleteItem>}
            </Autocomplete>
          </ModalContent>
        </Modal>
      )}
      {coding && <CodeSheet line={{ id: coding.id, description: coding.description === "Producto sin nombre" ? "" : coding.description }} branch={b} onPick={(code, name, fresh, price) => asProduct(coding, code, name, fresh, price)} onClose={() => setCoding(null)} />}
    </div>
  );
}

/** Her own quick way to add a product that came without being on the order; the store counts it like the rest. */
export function AddProduct({ order, branch: b }: { order: PurchaseOrder; branch: BusinessBranch }) {
  const [id, setId] = useState("");
  const add = (code: string, name: string, fresh: boolean, price?: number) => {
    if (onStore(order, b).some((l) => l.links[b]?.code === code)) return toast.error("Ese producto ya está en el pedido");
    const line: OrderLine = {
      ...(price ? { price } : {}),
      id, description: name, group: "", links: { [b]: { code, name } }, is_new: { [b]: fresh }, qty: { [b]: 1 }, unit: "und", note: "", ordered: { [b]: 0 }, unbilled: { [b]: true },
      // Already counted the rest: only this one opens for the store.
      ...(order.reception?.[b] ? { recount: { [b]: true } } : {}),
    };
    useOrderStore.getState().setLines([...useOrderStore.getState().order!.lines, line]);
  };
  return (
    <>
      <Button variant="flat" className="shrink-0" startContent={<IconPlus size={18} />} onPress={() => setId(crypto.randomUUID())}>
        Agregar producto
      </Button>
      {id && <CodeSheet line={{ id, description: "" }} branch={b} onPick={add} onClose={() => setId("")} />}
    </>
  );
}
