"use client";

import BranchLink from "@/components/general/BranchLink";
import { useOrderStore } from "@/store/orderStore";
import { draftLabel, lineQty } from "@/utils/orders.utils";
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownSection, DropdownTrigger } from "@heroui/react";
import { IconCheck, IconChevronDown, IconClipboardList, IconPlus } from "@tabler/icons-react";
import { useEffect } from "react";
import { toast } from "sonner";

/** Strip above the inventory table: the active draft, a switcher between drafts, and a link to it. */
export default function OrderBar() {
  const order = useOrderStore((s) => s.order);
  const save = useOrderStore((s) => s.save);
  const drafts = useOrderStore((s) => s.drafts);

  useEffect(() => {
    const store = useOrderStore.getState();
    store.restoreActive().then(() => store.loadDrafts());
  }, []);

  const draft = order?.status === "DRAFT" ? order : null;
  const count = draft?.lines.filter((l) => lineQty(l) > 0).length ?? 0;
  // The active draft's label comes from live state, the others from the last list.
  const label = draft ? draftLabel(draft) : null;

  const switchTo = async (id: string) => {
    const store = useOrderStore.getState();
    if (id === draft?.id) return;
    await store.open(id);
    store.loadDrafts();
  };

  return (
    <div className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-1.5 text-xs">
      <IconClipboardList size={18} className="text-primary shrink-0" />
      <Dropdown>
        <DropdownTrigger>
          <Button size="sm" variant="light" className="h-7 min-w-0 flex-1 justify-start gap-1 px-1 text-xs" endContent={<IconChevronDown size={14} className="shrink-0" />}>
            <span className="truncate">
              {draft ? (
                <>
                  Pedido {label} · <b>{count}</b> {count === 1 ? "producto" : "productos"}
                  <span className="text-soft-light">
                    {save === "saving" ? " · guardando…" : save === "error" ? " · no se pudo guardar" : ""}
                  </span>
                </>
              ) : (
                <span className="text-soft-light">
                  {drafts.length ? "Elegir un pedido…" : "Escribe una cantidad para empezar un pedido"}
                </span>
              )}
            </span>
          </Button>
        </DropdownTrigger>
        <DropdownMenu
          aria-label="Pedidos en borrador"
          onAction={async (key) => {
            if (key === "new") {
              try {
                await useOrderStore.getState().startNew();
              } catch {
                toast.error("No se pudo crear el pedido");
              }
            } else {
              switchTo(String(key));
            }
          }}
        >
          <DropdownSection title="Borradores" showDivider>
            {drafts.length ? (
              drafts.map((d) => (
                <DropdownItem
                  key={d.id}
                  description={`${d.id === draft?.id ? count : d.line_count} ${(d.id === draft?.id ? count : d.line_count) === 1 ? "producto" : "productos"}${d.supplier && d.ref ? ` · ${d.supplier}` : ""}`}
                  endContent={d.id === draft?.id ? <IconCheck size={16} className="text-primary" /> : null}
                >
                  {d.id === draft?.id ? label : draftLabel(d)}
                </DropdownItem>
              ))
            ) : (
              <DropdownItem key="none" isDisabled>
                No hay borradores
              </DropdownItem>
            )}
          </DropdownSection>
          <DropdownSection>
            <DropdownItem key="new" startContent={<IconPlus size={16} />}>
              Nuevo pedido
            </DropdownItem>
          </DropdownSection>
        </DropdownMenu>
      </Dropdown>
      <Button
        as={BranchLink}
        href={draft ? `/dashboard/pedidos/${draft.id}` : "/dashboard/pedidos"}
        size="sm"
        variant="flat"
        color="primary"
        className="shrink-0"
      >
        {draft ? "Ver pedido" : "Pedidos"}
      </Button>
    </div>
  );
}
