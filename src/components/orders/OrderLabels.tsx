"use client";

import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch, BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { labelStep, needsLabels } from "@/utils/label-status";
import { orderLabels } from "@/utils/labels";
import { PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button, Checkbox, Input, Modal, ModalContent, Spinner } from "@heroui/react";
import { IconCheck, IconMinus, IconPlus, IconPrinter, IconX } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

export type Item = { code: string; name: string; qty: number };

export type Printer = "checking" | "up" | "down";

/** Asked once when the screen opens, and again only on her tap: no polling. */
export function usePrinter(branch: BusinessBranch) {
  const [state, setState] = useState<Printer>("checking");
  const check = useCallback(() => {
    setState("checking");
    authFetch(`/api/labels/print?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => setState(d.up ? "up" : "down"))
      .catch(() => setState("down"));
  }, [branch]);
  useEffect(() => check(), [check]);
  return { state, check };
}

export function PrinterDot({ state, check }: { state: Printer; check: () => void }) {
  return (
    <button type="button" disabled={state === "checking"} onClick={check} className={`flex items-center gap-1.5 text-xs ${state === "down" ? "text-warning" : "text-soft-light"}`}>
      <span className={`size-2 rounded-full ${state === "up" ? "bg-success" : state === "down" ? "bg-warning" : "animate-pulse bg-light/40"}`} />
      {state === "up" ? "Impresora lista" : state === "down" ? "Sin conexión · Reintentar" : "Buscando impresora…"}
    </button>
  );
}

/** Sends to the store's depot printer. True when the printer's computer took them. */
export async function print(branch: BusinessBranch, items: Item[], orderId?: string) {
  try {
    const data = await authFetch("/api/labels/print", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, order_id: orderId, items }) }).then((r) => r.json());
    if (data.success) toast.success(`Enviado a la impresora de ${BUSINESS_BRANCH_MAP[branch].title}`);
    else toast.error(`${BUSINESS_BRANCH_MAP[branch].title}: ${data.message}`);
    return !!data.success;
  } catch {
    toast.error(`${BUSINESS_BRANCH_MAP[branch].title}: no se pudo enviar`);
    return false;
  }
}

export function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const set = (next: number) => onChange(Math.min(1000, Math.max(0, Math.floor(next) || 0)));
  return (
    <div className="flex items-center gap-1">
      <Button isIconOnly variant="flat" aria-label="Una menos" onPress={() => set(value - 1)}>
        <IconMinus size={18} />
      </Button>
      <Input type="number" inputMode="numeric" aria-label="Cantidad de etiquetas" className="w-20" classNames={{ input: "text-center text-lg font-semibold" }} value={String(value)} onValueChange={(v) => set(Number(v))} />
      <Button isIconOnly variant="flat" aria-label="Una más" onPress={() => set(value + 1)}>
        <IconPlus size={18} />
      </Button>
    </div>
  );
}

/** A received order: product by product, to stick them as they come out, or all that is left at once. */
export default function OrderLabels({ branch, order, onPrinted, onClose }: { branch: BusinessBranch; order: PurchaseOrder; onClose: () => void; onPrinted?: (printed: Record<string, number>) => void }) {
  const { snapshot, refresh } = useInventory(branch);
  const products = snapshot?.products ?? [];
  useEffect(() => {
    refresh();
  }, [refresh]);
  const [made] = useState(() => orderLabels(order.lines, branch));
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(made.items.map((i) => [i.code, i.qty])));
  const [printed, setPrinted] = useState<Record<string, number>>(order.labels_printed?.[branch] ?? {});
  const [sending, setSending] = useState(false);
  // Many labels at once cost paper: the big button first asks, in a sheet on top.
  const [sure, setSure] = useState(false);
  const printer = usePrinter(branch);
  const names = new Map(products.map((p) => [p.code, p.name]));
  // Until the inventory answers, the names the order itself keeps.
  const linked = new Map(order.lines.flatMap((l) => (l.links[branch] ? [[l.links[branch]!.code, l.links[branch]!.name] as const] : [])));
  const items = made.items.map(({ code }) => ({ code, name: names.get(code) ?? linked.get(code) ?? code, qty: qty[code] }));
  const left = items.filter((i) => !(i.code in printed) && i.qty > 0);
  // What she ticks to print together; with nothing ticked the big button takes what is left, or everything again.
  const [picked, setPicked] = useState<string[]>([]);
  const chosen = items.filter((i) => picked.includes(i.code) && i.qty > 0);
  const batch = chosen.length ? chosen : left.length ? left : items.filter((i) => i.qty > 0);
  const pick = (codes: string[]) => {
    setPicked(codes);
    setSure(false);
  };
  const total = batch.reduce((sum, i) => sum + i.qty, 0);

  const send = async (list: Item[]) => {
    setSure(false);
    setSending(true);
    if (await print(branch, list, order.id)) {
      const now = { ...printed, ...Object.fromEntries(list.map((i) => [i.code, i.qty])) };
      setPrinted(now);
      onPrinted?.(now);
      pick([]);
    }
    setSending(false);
  };

  return (
    // Only the list scrolls: the title and the button have their own room, so nothing passes under them.
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2">
        <h1 className="min-w-0 flex-1 truncate pr-2 text-lg font-semibold">{order.supplier || "Pedido"}</h1>
        <span className="text-sm tabular-nums text-soft-light">
          {items.length - left.length} de {items.length}
        </span>
        <Button isIconOnly variant="light" radius="full" aria-label="Cerrar" className="shrink-0" onPress={onClose}>
          <IconX size={20} />
        </Button>
      </div>
      <div className="shrink-0">
        <PrinterDot {...printer} />
      </div>
      <div className="-m-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden p-1">
      {!!made.missing.length && <p className="rounded-xl bg-warning/10 p-3 text-sm text-warning">Sin código, no se pueden imprimir: {made.missing.join(", ")}</p>}
      {items.length > 1 && (
        <Checkbox color="default" className="ml-1" isSelected={picked.length === items.length} isIndeterminate={!!picked.length && picked.length < items.length} onValueChange={(on) => pick(on ? items.map((i) => i.code) : [])}>
          <span className="text-sm text-soft-light">Seleccionar todos</span>
        </Checkbox>
      )}
      {items.map((item) => {
        const done = item.code in printed;
        const ordered = made.items.find((i) => i.code === item.code)!.qty;
        const changed = item.qty !== ordered;
        return (
          // The empty space beside the buttons (they drop to a second row on a phone) ticks too.
          <div key={item.code} onClick={(e) => e.target === e.currentTarget && pick(picked.includes(item.code) ? picked.filter((c) => c !== item.code) : [...picked, item.code])} className={`flex shrink-0 cursor-pointer flex-wrap items-center rounded-2xl ${changed ? "ring-2 ring-warning" : picked.includes(item.code) ? "ring-2 ring-light/60" : ""} ${changed ? "bg-warning/10" : done ? "bg-success/10" : "bg-light/5"}`}>
            {/* The name is part of the tick: a finger does not have to find the little box. */}
            <Checkbox color="default" classNames={{ base: "m-0 min-w-52 max-w-full flex-1 gap-2 self-stretch p-3", label: "min-w-0 flex-1" }} isSelected={picked.includes(item.code)} onValueChange={(on) => pick(on ? [...picked, item.code] : picked.filter((c) => c !== item.code))}>
              <span className="block text-sm font-medium">{item.name}</span>
              <span className="flex items-center gap-2 text-xs text-soft-light">
                {item.code}
                {done && (
                  <span className="flex items-center gap-1 text-success">
                    <IconCheck size={14} /> {printed[item.code]} impresas
                  </span>
                )}
              </span>
              {changed && <span className="block pt-1 text-xs font-semibold text-warning">Ojo: en el pedido son {ordered}, vas a imprimir {item.qty}</span>}
            </Checkbox>
            <div className="ml-auto flex items-center gap-2 py-3 pr-3">
              <Stepper value={item.qty} onChange={(v) => setQty((all) => ({ ...all, [item.code]: v }))} />
            </div>
          </div>
        );
      })}
      </div>
      {!!items.length && (
        <div className="shrink-0">
          <Button className={`h-14 w-full text-lg font-semibold ${MAIN_BUTTON}`} isDisabled={!total || printer.state === "down"} isLoading={sending} onPress={() => (batch.length === 1 ? send(batch) : setSure(true))}>
            {chosen.length ? `Imprimir ${chosen.length} ${chosen.length === 1 ? "producto" : "productos"} (${total})` : left.length === items.length ? `Imprimir todas (${total})` : left.length ? `Imprimir las que faltan (${total})` : `Reimprimir todas (${total})`}
          </Button>
          <Modal isOpen={sure} onClose={() => setSure(false)} size="sm" {...SHEET} hideCloseButton>
            <ModalContent className="bg-layer-3">
              <div className="flex flex-col gap-3 p-5 text-center">
                <h2 className="text-lg font-semibold">¿Imprimir las etiquetas?</h2>
                <div>
                  <p className="text-5xl font-semibold tabular-nums">{total}</p>
                  <p className="text-sm text-soft-light">
                    etiquetas · {batch.length} productos · impresora de {BUSINESS_BRANCH_MAP[branch].title}
                  </p>
                </div>
                <Button className={`mt-2 h-14 w-full text-lg font-semibold ${MAIN_BUTTON}`} isDisabled={!total || printer.state === "down"} onPress={() => send(batch)}>
                  Sí, imprimir
                </Button>
                <Button variant="flat" className="h-14 w-full text-lg font-semibold" onPress={() => setSure(false)}>
                  Todavía no
                </Button>
              </div>
            </ModalContent>
          </Modal>
        </div>
      )}
    </div>
  );
}

/** The order's labels without leaving the order. Read again when opened: it brings what was already printed. */
export function OrderLabelsButton({ branch, order: shown }: { branch: BusinessBranch; order: PurchaseOrder }) {
  const orderId = shown.id;
  // What was printed from this sheet, over the order the page loaded before.
  const [printed, setPrinted] = useState<Record<string, number>>();
  const now = printed ? { ...shown, labels_printed: { ...shown.labels_printed, [branch]: printed } } : shown;
  const pending = needsLabels(now, branch);
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<PurchaseOrder>();
  const show = async () => {
    setOrder(undefined);
    setOpen(true);
    const data = await authFetch(`/api/orders/${orderId}`)
      .then((r) => r.json())
      .catch(() => null);
    if (data?.success) setOrder(data.order);
    else {
      setOpen(false);
      toast.error("No se pudo abrir el pedido");
    }
  };
  return (
    <>
      <Button variant="flat" className="h-12 shrink-0" startContent={<IconPrinter size={18} />} onPress={show}>
        {now.labels_printed?.[branch] ? "Reimprimir etiquetas" : "Imprimir etiquetas"}
      </Button>
      {now.labels_stuck?.[branch] ? (
        <p className="-mt-2 text-xs text-success">Etiquetas pegadas ✓ ({now.labels_stuck[branch].by})</p>
      ) : (
        labelStep(now, branch) === "stick" && <p className="-mt-2 text-xs text-warning">Falta que peguen las etiquetas.</p>
      )}
      {pending && <p className="-mt-2 text-xs text-warning">Falta imprimir etiquetas: el pedido sigue en «Por hacer».</p>}
      <Modal isOpen={open} onClose={() => setOpen(false)} size="2xl" scrollBehavior="inside" {...SHEET} hideCloseButton>
        <ModalContent className="max-h-[92dvh] bg-layer-2">
          <div className="flex min-h-0 flex-col p-4">{order ? <OrderLabels branch={branch} order={order} onPrinted={setPrinted} onClose={() => setOpen(false)} /> : <Spinner color="default" className="p-8" />}</div>
        </ModalContent>
      </Modal>
    </>
  );
}
