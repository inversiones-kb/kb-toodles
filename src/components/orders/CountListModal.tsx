"use client";

import UnitChips from "./UnitChips";
import type { Pairing } from "./QtyInput";
import useSales from "@/hooks/useSales";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { buildCountItems, MAX_COUNT_ITEMS } from "@/utils/count-list";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { cleanName } from "@/utils/orders.utils";
import { weeklyPace } from "@/utils/stock-minimums";
import { Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

/** Picks the products of a public "how much to order" link and creates it. Mounted only while open. */
export default function CountListModal({
  onClose, branch, products, pairing, initialSearch, months,
}: {
  onClose: () => void; branch: BusinessBranch; products: InventoryProduct[]; pairing: Pairing; initialSearch: string; months: number;
}) {
  const own = useSales(branch);
  const other = useSales(pairing.other);
  const [search, setSearch] = useState(initialSearch);
  const [unit, setUnit] = useState("und");
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const ready = !!pairing.products && !!own.sales && !!other.sales;

  const items = useMemo(() => {
    if (!ready) return [];
    const paceOf = (b: BusinessBranch, code: string) => {
      const s = (b === branch ? own.sales : other.sales)?.[code];
      return weeklyPace(s?.u ?? 0, months, s?.o ?? 0);
    };
    return buildCountItems(branch, search, products, pairing.products!, pairing.twinFor, paceOf).map((item) => {
      // What earlier orders taught about each pack, so she isn't asked again.
      const packs = Object.fromEntries(
        Object.entries(item.links).flatMap(([b, link]) => {
          const m = pairing.memoryOf(b as BusinessBranch, link.code);
          return m?.unit && m.pieces_per_unit ? [[m.unit, m.pieces_per_unit]] : [];
        }),
      );
      return Object.keys(packs).length ? { ...item, packs } : item;
    });
  }, [ready, search, products, pairing, own.sales, other.sales, branch, months]);
  const chosen = items.filter((i) => !skip.has(i.name));

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value).then(() => toast.success("Enlace copiado"), () => toast.error("Copia el enlace a mano"));
  };

  const create = async () => {
    setSaving(true);
    try {
      const res = await authFetch("/api/count-lists", { method: "POST", body: JSON.stringify({ title: search.trim().slice(0, 100), unit: unit.trim() || "und", items: chosen }) });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      const url = `${location.origin}/conteo/${data.token}`;
      setLink(url);
      await copy(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear el enlace");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="2xl" scrollBehavior="inside" classNames={{ base: "max-sm:m-2" }}>
      <ModalContent>
        <ModalHeader>Pedir cantidades por enlace</ModalHeader>
        <ModalBody className="gap-3">
          {link ? (
            <>
              <p className="text-sm">Mándale este enlace. Vence en 7 días; la respuesta aparece en Pedidos.</p>
              <Input isReadOnly aria-label="Enlace" value={link} />
              <Button variant="flat" onPress={() => copy(link)}>Copiar enlace</Button>
            </>
          ) : (
            <>
              <Input label="Buscar (varias búsquedas separadas por coma)" placeholder="keraton, lissia" value={search} onValueChange={setSearch} />
              <div className="flex flex-col gap-2">
                <Input size="sm" label="Unidad en que responde" value={unit} onValueChange={setUnit} />
                <UnitChips value={unit} onPick={setUnit} />
              </div>
              <p className="text-xs text-soft-light" role="status">
                {own.error || other.error
                  ? own.error || other.error
                  : !ready
                    ? "Cargando las dos tiendas…"
                    : `${chosen.length} de ${items.length} productos (incluye los que no están bajo el mínimo). Desmarca lo que no va.`}
                {chosen.length > MAX_COUNT_ITEMS && ` Máximo ${MAX_COUNT_ITEMS}: afina la búsqueda.`}
              </p>
              <ul>
                {items.map((i) => (
                  <li key={i.id} className="rounded-lg px-2 py-1.5 even:bg-light/5">
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={!skip.has(i.name)}
                        onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(i.name)) n.add(i.name); return n; })}
                      />
                      <span className="min-w-0 flex-1 break-words">{cleanName(i.name)}</span>
                      <span className="text-xs text-soft-light">
                        {(["la-fria", "colon"] as const).map((b) => `${BUSINESS_BRANCH_MAP[b].title} ${i.stock[b] ?? "—"}`).join(" · ")}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onClose}>Cerrar</Button>
          {!link && (
            <Button color="primary" onPress={create} isLoading={saving} isDisabled={!chosen.length || chosen.length > MAX_COUNT_ITEMS}>
              Crear enlace
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
