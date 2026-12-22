"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import BranchLink from "@/components/general/BranchLink";
import LineEditor from "@/components/orders/LineEditor";
import OrderReceipts from "@/components/orders/OrderReceipts";
import OrderRectify from "@/components/orders/OrderRectify";
import SupplierInput from "@/components/orders/SupplierInput";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { isDecided, linkedTo } from "@/utils/link-index";
import type { ProductMemory } from "@/types/productMemory.types";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import { useMemoryStore } from "@/store/memoryStore";
import { applyMemoryLinks, autoPair, buildNameIndex, costSuggestion, groupLines, orderFileName, orderTotal } from "@/utils/orders.utils";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { ORDER_STATUS_MAP } from "@/validations/purchase-order.validations";
import {
  Button,
  Chip,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  useDisclosure,
} from "@heroui/react";
import { IconDots, IconInvoice, IconPlus } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
/**
 * A header field that keeps its own text while she types: writing to the order on every key redrew
 * every line. The order gets it after a pause or on leaving the field.
 */
function HeaderInput({ value, onCommit, ...props }: Omit<ComponentProps<typeof Input>, "value"> & { value: string; onCommit: (value: string) => void }) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const commit = (next: string) => {
    clearTimeout(timer.current);
    if (next !== value) onCommit(next);
  };
  return (
    <Input
      {...props}
      value={text}
      onValueChange={(next) => {
        setText(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => commit(next), 800);
      }}
      onBlur={() => commit(text)}
    />
  );
}

export default function OrderEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useBranchRouter();
  const order = useOrderStore((s) => s.order);
  const loading = useOrderStore((s) => s.loading);
  const loadError = useOrderStore((s) => s.loadError);
  const save = useOrderStore((s) => s.save);
  // Only a draft is edited by default; later, "Corregir productos" in the menu opens the editor.
  const [fixing, setFixing] = useState(false);
  const deleteModal = useDisclosure();

  const store = useOrderStore.getState();
  useEffect(() => {
    store.open(id);
    return () => {
      useOrderStore.getState().flush();
    };
  }, [id]);

  // Both catalogs give the live stock beside each line (and the pairing below).
  const invLaFria = useInventory("la-fria");
  const invColon = useInventory("colon");
  const laFria = invLaFria.snapshot?.products;
  const colon = invColon.snapshot?.products;
  const searching = { "la-fria": !laFria && !invLaFria.error, colon: !colon && !invColon.error };
  const catalogs = useMemo<Record<BusinessBranch, typeof laFria>>(() => ({ "la-fria": laFria, colon }), [laFria, colon]);
  const byCode = useMemo(() => {
    const map = (products: typeof laFria) => new Map((products ?? []).map((p) => [p.code, p]));
    return { "la-fria": map(laFria), colon: map(colon) };
  }, [laFria, colon]);

  // Confirmed links first. What nobody decided yet pairs as before: remembered from a sent order, else an
  // identical name; the rest are linked by hand from the line.
  const links = useProductLinks();
  const memory = useMemoryStore((s) => s.byBranch);
  useEffect(() => {
    useMemoryStore.getState().load();
  }, []);
  useEffect(() => {
    // Waits for the links: a name guess made before they arrive would stay saved on the order.
    if (!order || !laFria || !colon || !links) return;
    const remembered = applyMemoryLinks(order.lines, (b, code) => {
      const other: BusinessBranch = b === "colon" ? "la-fria" : "colon";
      const linked = linkedTo(links, b, code, other);
      if (linked !== undefined) {
        const twin = linked ? byCode[other].get(linked) : undefined;
        return twin && ({ link: { code: twin.code, name: twin.name } } as ProductMemory);
      }
      const known = memory[b]?.[code];
      return known?.link && isDecided(links, other, known.link.code) ? undefined : known;
    });
    const undecided = (b: BusinessBranch, list: NonNullable<typeof laFria>) => buildNameIndex(list.filter((p) => !isDecided(links, b, p.code)));
    const paired = autoPair(remembered ?? order.lines, { "la-fria": undecided("la-fria", laFria), colon: undecided("colon", colon) }) ?? remembered;
    if (paired) useOrderStore.getState().setLines(paired);
  }, [order?.lines, laFria, colon, memory, links]);

  const isDraft = order?.status === "DRAFT";
  const editing = isDraft || fixing;

  const total = order ? orderTotal(order.lines) : 0;
  const groups = useMemo(() => (order ? groupLines(order.lines) : []), [order?.lines]);

  const downloadPdf = async () => {
    if (!order) return;
    try {
      // Loaded on demand: the PDF library is only needed here.
      const { orderPdf } = await import("@/utils/order-pdf");
      // The PDF takes a bitmap, not SVG: the logo is drawn once at 4x so it prints sharp.
      const img = new window.Image();
      img.src = "/logo.svg";
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width * 4, height: img.height * 4 });
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      orderPdf(order, { data: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height }).save(orderFileName(order));
    } catch {
      toast.error("No se pudo generar el PDF");
    }
  };

  const deleteOrder = async () => {
    const res = await authFetch(`/api/orders/${id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("No se pudo eliminar el pedido");
    useOrderStore.getState().close();
    router.replace("/dashboard/pedidos");
  };

  if (loadError) return <p className="p-6 text-sm text-danger">{loadError}</p>;
  if (!order || loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Cargando pedido…" />
      </div>
    );
  }

  const status = ORDER_STATUS_MAP[order.status];
  const refs = order.ref ? ` · ${order.ref}` : "";

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0 max-sm:overflow-y-auto print:h-auto print:bg-transparent print:p-0">
        <div className="sticky top-0 z-10 flex flex-col gap-3 print:hidden">
          {/* Discreet identification: who, which invoice, where it stands. Fields only while the draft is open. */}
          <div className="flex items-center gap-2">
            <IconInvoice size={18} className="shrink-0 text-soft-light" />
            <p className="min-w-0 flex-1 truncate text-sm">
              <span className="font-medium">{order.supplier || "Sin proveedor"}</span>
              <span className="text-soft-light">{refs}</span>
            </p>
            <Chip color={status.color} variant="flat" size="sm">{status.title}</Chip>
            <span className="text-xs text-soft-light max-sm:hidden">{save === "saving" ? "Guardando…" : save === "error" ? "No se pudo guardar" : "Guardado"}</span>
            <Dropdown>
              <DropdownTrigger>
                <Button isIconOnly size="sm" variant="flat" aria-label="Más acciones del pedido">
                  <IconDots size={18} />
                </Button>
              </DropdownTrigger>
              <DropdownMenu
                aria-label="Acciones del pedido"
                onAction={(key) => {
                  if (key === "pdf") downloadPdf();
                  if (key === "fix") setFixing((v) => !v);
                  if (key === "draft") store.setStatus("DRAFT");
                  if (key === "delete") deleteModal.onOpen();
                }}
              >
                <DropdownItem key="pdf">Descargar PDF para el proveedor</DropdownItem>
                {!isDraft ? <DropdownItem key="fix">{fixing ? "Cerrar la corrección" : "Corregir productos"}</DropdownItem> : null}
                {order.status === "SENT" ? <DropdownItem key="draft">Volver a borrador</DropdownItem> : null}
                <DropdownItem key="delete" className="text-danger" color="danger">
                  Eliminar pedido
                </DropdownItem>
              </DropdownMenu>
            </Dropdown>
          </div>
          {editing && (
            <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[8rem_1fr_auto]">
              <HeaderInput
                key={`ref-${order.id}`}
                aria-label="Referencia"
                placeholder="Referencia (ej. 7)"
                size="sm"
                variant="flat"
                value={order.ref}
                onCommit={(ref) => store.patchOrder({ ref })}
                classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
              />
              <SupplierInput
                key={`supplier-${order.id}`}
                value={order.supplier}
                onCommit={(supplier) => store.patchOrder({ supplier })}
                className="max-sm:col-span-2 sm:order-2"
                inputProps={{ classNames: { inputWrapper: FIELD, input: "max-sm:text-base" } }}
              />
              {isDraft && (
                <Button size="sm" color="primary" onPress={() => store.setStatus("SENT")} className="max-sm:col-span-2 max-sm:h-10 sm:order-3">
                  Enviar pedido
                </Button>
              )}
            </div>
          )}
        </div>

        {!isDraft && order.adn_loaded && Object.keys(order.adn_loaded).length > 0 && order.status === "SENT" && (
          <p className="rounded-xl bg-light/5 p-3 text-xs text-soft-light">
            Ya está anotado en ADN ({Object.entries(order.adn_loaded).map(([b, v]) => `${BUSINESS_BRANCH_MAP[b as BusinessBranch].title}: nota ${v.note}`).join(" · ")}), pero la mercancía todavía no llega.
          </p>
        )}
        {(order.status === "RECTIFIED" || order.status === "LOADED") && <OrderReceipts orderId={id} status={order.status} />}

        {!isDraft && !fixing && <OrderRectify order={order} />}

        {editing && (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 max-sm:flex-none max-sm:overflow-visible print:hidden">
            {total > 0 && <p className="text-xs text-soft-light">Costo estimado: ${money.format(total)}</p>}
            {!order.lines.length && (
              <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-soft-light">
                <p>Aún no hay productos. Búscalos en el inventario y escribe la cantidad en «Pedir».</p>
                <Button as={BranchLink} href="/dashboard/inventario" color="primary" size="sm">
                  Ir al inventario
                </Button>
              </div>
            )}
            {groups.map(({ group, lines }) => (
              <div key={group} className="flex flex-col gap-2">
                <h3 className="px-1 pt-1 text-xs uppercase text-soft-light">{group}</h3>
                {lines.map((l) => (
                  <LineEditor
                    key={l.id}
                    line={l}
                    catalogs={catalogs}
                    searching={searching}
                    suggestion={
                      BUSINESS_BRANCHES.map((b) => (l.links[b] ? costSuggestion(memory[b]?.[l.links[b]!.code], order?.supplier ?? "") : null)).find(Boolean) ?? null
                    }
                    groups={groups.map((g) => g.group)}
                    stock={Object.fromEntries(
                      BUSINESS_BRANCHES.flatMap((b) => {
                        const p = l.links[b] && byCode[b].get(l.links[b]!.code);
                        return p ? [[b, p.stock]] : [];
                      }),
                    )}
                  />
                ))}
              </div>
            ))}
            <div className="flex flex-wrap gap-2 pb-2">
              <Button as={BranchLink} href="/dashboard/inventario" size="sm" variant="flat" startContent={<IconPlus size={16} />}>
                Agregar desde el inventario
              </Button>
              <Button size="sm" variant="flat" onPress={() => store.addFreeLine()} startContent={<IconPlus size={16} />}>
                Línea libre
              </Button>
            </div>
          </div>
        )}
      </section>

      <Modal isOpen={deleteModal.isOpen} onClose={deleteModal.onClose}>
        <ModalContent>
          <ModalHeader>¿Eliminar este pedido?</ModalHeader>
          <ModalBody>
            <p>Dejará de aparecer en la lista de pedidos.</p>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={deleteModal.onClose}>Cancelar</Button>
            <Button color="danger" onPress={deleteOrder}>Sí, eliminar</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </main>
  );
}
