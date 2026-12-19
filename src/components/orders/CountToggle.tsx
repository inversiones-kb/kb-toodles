"use client";

import type { Pairing } from "./QtyInput";
import { useCountDraft } from "@/store/countDraftStore";
import { BusinessBranch } from "@/types/businessBranch.types";
import { draftEntry, draftKey, MAX_COUNT_ITEMS } from "@/utils/count-list";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { Button } from "@heroui/react";
import { IconCheck, IconPlus } from "@tabler/icons-react";
import { toast } from "sonner";

type Props = { branch: BusinessBranch; pairing: Pairing; search: string };

/** The entries for these products, or nothing if they don't fit in the list. */
const fits = (groups: (Props & { products: InventoryProduct[] })[]) => {
  const added = new Date().toISOString();
  const entries = Object.fromEntries(
    groups.flatMap(({ branch, pairing, search, products }) => products.map((p) => draftEntry(branch, p, pairing.twinFor(p), search, added))),
  );
  const total = new Set([...Object.keys(useCountDraft.getState().items), ...Object.keys(entries)]).size;
  if (total <= MAX_COUNT_ITEMS) return entries;
  toast.error(`La lista admite hasta ${MAX_COUNT_ITEMS} productos`);
  return null;
};

/** Puts one product on the shared "pedir por enlace" list, or takes it off. */
export default function CountToggle({ product, ...props }: Props & { product: InventoryProduct }) {
  const key = draftKey(props.branch, product.code, props.pairing.twinFor(product)?.code);
  const on = useCountDraft((s) => !!s.items[key]);
  const toggle = () => {
    const { change } = useCountDraft.getState();
    if (on) return change({ [key]: null });
    const entries = fits([{ ...props, products: [product] }]);
    if (entries) change(entries);
  };
  return (
    <Button
      size="sm"
      variant={on ? "flat" : "light"}
      color={on ? "primary" : "default"}
      className="h-7 min-w-0 gap-1 px-2 text-xs"
      // Without the other catalog the product could not be matched with its twin.
      isDisabled={props.pairing.loading}
      aria-pressed={on}
      aria-label={`${on ? "Quitar de" : "Agregar a"} la lista por enlace: ${product.name}`}
      onPress={toggle}
      startContent={on ? <IconCheck size={14} /> : <IconPlus size={14} />}
    >
      Lista
    </Button>
  );
}

/** Everything the current search shows, in one tap. */
export function CountAddAll({ groups }: { groups: (Props & { products: InventoryProduct[] })[] }) {
  const total = groups.reduce((n, g) => n + g.products.length, 0);
  return (
    <Button
      size="sm"
      variant="flat"
      isDisabled={groups.some((g) => g.pairing.loading)}
      onPress={() => {
        const entries = fits(groups);
        if (!entries) return;
        useCountDraft.getState().change(entries);
        toast.success(`${total} en la lista por enlace`);
      }}
    >
      Agregar estos {total} a la lista
    </Button>
  );
}
