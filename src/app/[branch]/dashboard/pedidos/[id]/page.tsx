"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import BranchLink from "@/components/general/BranchLink";
import LineEditor from "@/components/orders/LineEditor";
import InvoiceDraft, { DraftProgress } from "@/components/orders/InvoiceDraft";
import { InvoiceButton } from "@/components/orders/InvoicePhotos";
import TwinLines from "@/components/orders/TwinLines";
import InvoiceScan from "@/components/orders/InvoiceScan";
import OrderRectify from "@/components/orders/OrderRectify";
import SupplierInput from "@/components/orders/SupplierInput";
import OrderDebt from "@/components/debts/OrderDebt";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { isDecided, linkedTo } from "@/utils/link-index";
import { storesOf } from "@/utils/order-stage";
import type { ProductMemory } from "@/types/productMemory.types";
import { authFetch } from "@/lib/auth-fetch";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import { useOrderStore } from "@/store/orderStore";
import { useMemoryStore } from "@/store/memoryStore";
import { applyMemoryLinks, autoPair, autoRef, buildNameIndex, costSuggestion, groupLines, orderFileName, orderTotal } from "@/utils/orders.utils";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { ORDER_STATUS_MAP } from "@/validations/purchase-order.validations";
import {
  Button,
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
import { IconFileOff, IconChevronLeft, IconDots, IconPlus } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { Fragment, ComponentProps, useEffect, useMemo, useRef, useState } from "react";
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
  const debtModal = useDisclosure();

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

  if (loadError) {
    // Gone (deleted, or an old link) is not the same as a failed load, which is worth another try.
    const gone = loadError === "Pedido no encontrado";
    return (
      <main className="flex h-full">
        <section className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-3xl bg-layer-2 p-6 text-center">
          <IconFileOff size={40} className="text-soft-light" />
          <p className="text-base">{gone ? "Este pedido ya no existe" : "No se pudo abrir el pedido"}</p>
          <p className="max-w-64 text-sm text-soft-light">{gone ? "Puede que lo hayan borrado o que el enlace sea viejo." : loadError}</p>
          <div className="flex w-full max-w-64 flex-col gap-2 pt-2">
            {!gone && (
              <Button variant="flat" className="h-12" onPress={() => store.open(id)}>
                Reintentar
              </Button>
            )}
            <Button className={`h-12 ${MAIN_BUTTON}`} onPress={() => router.replace("/dashboard/pedidos")}>
              Volver a pedidos
            </Button>
          </div>
        </section>
      </main>
    );
  }
  if (!order || loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Cargando pedido…" />
      </div>
    );
  }

  const status = ORDER_STATUS_MAP[order.status];

  return (
    <main className="flex gap-5 h-full">
      <section className={`w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0 max-sm:overflow-y-auto max-sm:overflow-x-hidden print:h-auto print:bg-transparent print:p-0 ${!isDraft && !fixing ? "overflow-y-auto" : ""}`}>
        <div className="sticky -top-3 z-30 -mx-3 -mt-3 flex shrink-0 flex-col gap-3 bg-layer-2 p-3 sm:rounded-t-3xl print:hidden">
          {/* Discreet identification: who, which invoice, where it stands. Fields only while the draft is open. */}
          <div className="flex items-center gap-2">
            <Button as={BranchLink} href="/dashboard/pedidos" isIconOnly size="sm" variant="flat" aria-label="Volver a los pedidos" className="shrink-0">
              <IconChevronLeft size={18} />
            </Button>
            <div className="min-w-0 flex-1">
              {editing ? (
                // The title is the supplier itself. Amber until there is one: the invoice memory depends on it.
                <SupplierInput
                  key={`supplier-${order.id}-${order.supplier}`}
                  value={order.supplier}
                  placeholder="Elegir proveedor"
                  onCommit={(supplier) => store.patchOrder({ supplier })}
                  inputProps={{ classNames: { inputWrapper: "h-7 min-h-7 bg-transparent px-0 shadow-none data-[hover=true]:bg-transparent group-data-[focus=true]:bg-transparent", input: "text-base font-semibold placeholder:text-warning" } }}
                />
              ) : (
                <p className="line-clamp-2 text-base font-semibold leading-tight">{order.supplier || "Sin proveedor"}</p>
              )}
              <p className="truncate text-xs text-soft-light">
                {[
                  editing && storesOf(order.lines).concat(order.lines.length ? [] : BUSINESS_BRANCHES.filter((b) => order.from_invoice?.[b])).map((b) => BUSINESS_BRANCH_MAP[b].title).join(" y "),
                  // Once sent, each store says its own stage below.
                  editing && status.title,
                  save === "saving" ? "Guardando…" : save === "error" ? "No se pudo guardar" : "",
                ].filter(Boolean).join(" · ")}
              </p>
            </div>
            {/* Started from an invoice: scanning it is what fills the order; afterwards it is only there to look at. */}
            {isDraft && BUSINESS_BRANCHES.filter((b) => order.from_invoice?.[b]).map((b) => <InvoiceScan key={b} order={order} branch={b} compact={order.lines.length > 0} label="Subir factura" />)}
            {!isDraft && <InvoiceButton orderId={order.id} />}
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
                  if (key === "debt") debtModal.onOpen();
                  if (key === "delete") deleteModal.onOpen();
                }}
              >
                <DropdownItem key="pdf">Descargar PDF para el proveedor</DropdownItem>
                <DropdownItem key="debt">Anotar deuda</DropdownItem>
                {!isDraft ? <DropdownItem key="fix">{fixing ? "Cerrar la corrección" : "Corregir productos"}</DropdownItem> : null}
                {order.status === "SENT" ? <DropdownItem key="draft">Volver a borrador</DropdownItem> : null}
                <DropdownItem key="delete" className="text-danger" color="danger">
                  Eliminar pedido
                </DropdownItem>
              </DropdownMenu>
            </Dropdown>
          </div>
          {isDraft && <DraftProgress order={order} />}
        </div>
        {/* At any stage: the invoice number often arrives after the order. It scrolls away: only who and how far stay in sight. */}
        {!(isDraft && order.from_invoice && !order.lines.length) && (
          <HeaderInput
            key={`ref-${order.id}-${order.ref}`}
            aria-label="Referencia"
            placeholder={autoRef(order.lines) || "Referencia (ej. 7)"}
            size="sm"
            variant="flat"
            value={order.ref}
            onCommit={(ref) => store.patchOrder({ ref })}
            startContent={<span className="shrink-0 text-xs text-soft-light">Ref.</span>}
            className="lg:max-w-xs"
            classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
          />
        )}

        {!isDraft && order.adn_loaded && Object.keys(order.adn_loaded).length > 0 && order.status === "SENT" && (
          <p className="rounded-xl bg-light/5 p-3 text-xs text-soft-light">
            Ya está anotado en ADN ({Object.entries(order.adn_loaded).map(([b, v]) => `${BUSINESS_BRANCH_MAP[b as BusinessBranch].title}: nota ${v.note}`).join(" · ")}), pero la mercancía todavía no llega.
          </p>
        )}

        <TwinLines order={order} />

        {!isDraft && !fixing && <OrderRectify order={order} />}

        {/* Started from an invoice: its rows are the cards. */}
        {isDraft && order.from_invoice && !!order.lines.length && (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto max-sm:flex-none max-sm:overflow-visible">
            {BUSINESS_BRANCHES.filter((b) => order.from_invoice?.[b]).map((b) => (
              <InvoiceDraft key={b} order={order} branch={b} />
            ))}
          </div>
        )}

        {editing && !(isDraft && order.from_invoice) && (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 max-sm:flex-none max-sm:overflow-visible print:hidden">
            {total > 0 && <p className="text-xs text-soft-light">Costo estimado: ${money.format(total)}</p>}
            {!order.lines.length && <p className="pt-8 text-center text-sm text-soft-light">Aún no hay productos.</p>}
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
            <div className="flex flex-col gap-1 pb-2">
              <Button as={BranchLink} href="/dashboard/inventario" color={order.lines.length ? "default" : "primary"} variant={order.lines.length ? "flat" : "solid"} className="shrink-0" startContent={<IconPlus size={18} />}>
                Agregar desde el inventario
              </Button>
              <Button size="sm" variant="light" className="shrink-0 self-center" onPress={() => store.addFreeLine()} startContent={<IconPlus size={16} />}>
                Línea libre
              </Button>
            </div>
          </div>
        )}
        {isDraft && !order.from_invoice && order.lines.length > 0 && (
          <div className="sticky -bottom-3 z-30 -mx-3 -mb-3 mt-auto shrink-0 bg-layer-2 p-3 print:hidden">
            <Button color="primary" className="h-12 w-full" onPress={() => store.setStatus("SENT")}>
              Crear pedido
            </Button>
          </div>
        )}
      </section>

      <OrderDebt orderId={order.id} supplier={order.supplier} isOpen={debtModal.isOpen} onClose={debtModal.onClose} />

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
