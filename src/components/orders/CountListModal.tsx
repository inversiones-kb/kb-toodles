"use client";

import UnitChips from "./UnitChips";
import useInventory from "@/hooks/useInventory";
import useSales from "@/hooks/useSales";
import { authFetch } from "@/lib/auth-fetch";
import { useCountDraft } from "@/store/countDraftStore";
import { useMemoryStore } from "@/store/memoryStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { draftItems, listName, MAX_COUNT_ITEMS, MAX_NAME } from "@/utils/count-list";
import { cleanName } from "@/utils/orders.utils";
import { weeklyPace } from "@/utils/stock-minimums";
import { Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { IconX } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

const MONTHS = 6;

/** Review of the shared list and its public "how much to order" link. Mounted only while open. */
export default function CountListModal({ onClose, branch }: { onClose: () => void; branch: BusinessBranch }) {
  const [laFria, colon] = [useInventory("la-fria").snapshot, useInventory("colon").snapshot];
  const salesLaFria = useSales("la-fria");
  const salesColon = useSales("colon");
  const draft = useCountDraft((s) => s.items);
  const memory = useMemoryStore((s) => s.byBranch);
  // Until she writes one, the name follows what is on the list.
  const [name, setName] = useState<string | null>(null);
  const [unit, setUnit] = useState("und");
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const ready = !!laFria && !!colon && !!salesLaFria.sales && !!salesColon.sales;

  // Blocks in the order they were started, as she will see them (figures are filled in when creating).
  const none = () => 0;
  const items = draftItems(draft, none, none);
  const sections = [...new Set(items.map((i) => i.section!))];
  const title = listName(sections);

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value).then(() => toast.success("Enlace copiado"), () => toast.error("Copia el enlace a mano"));
  };

  const create = async () => {
    if (!ready) return;
    setSaving(true);
    try {
      const sent = Object.keys(draft);
      const stock = { "la-fria": new Map(laFria.products.map((p) => [p.code, p.stock])), colon: new Map(colon.products.map((p) => [p.code, p.stock])) };
      const sales = { "la-fria": salesLaFria.sales!, colon: salesColon.sales! };
      const full = draftItems(
        draft,
        (b, code) => stock[b].get(code) ?? 0,
        (b, code) => weeklyPace(sales[b][code]?.u ?? 0, MONTHS, sales[b][code]?.o ?? 0),
      ).map((item) => {
        // What earlier orders taught about each pack, so she isn't asked again.
        const packs = Object.fromEntries(
          BUSINESS_BRANCHES.flatMap((b) => {
            const m = item.links[b] && memory[b]?.[item.links[b].code];
            return m?.unit && m.pieces_per_unit ? [[m.unit, m.pieces_per_unit]] : [];
          }),
        );
        return Object.keys(packs).length ? { ...item, packs } : item;
      });
      const res = await authFetch("/api/count-lists", { method: "POST", body: JSON.stringify({ title: name?.trim() || title, unit: unit.trim() || "und", items: full }) });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      const url = `${location.origin}/conteo/${data.token}`;
      setLink(url);
      // Only what went in the link leaves the list: something added meanwhile stays.
      useCountDraft.getState().change(Object.fromEntries(sent.map((k) => [k, null])));
      await copy(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear el enlace");
    } finally {
      setSaving(false);
    }
  };

  const keyOf = (links: (typeof items)[number]["links"]) => (links["la-fria"] ? `la-fria:${links["la-fria"].code}` : `colon:${links.colon!.code}`);

  return (
    <Modal isOpen onClose={onClose} size="2xl" scrollBehavior="inside" classNames={{ base: "max-sm:m-2" }}>
      <ModalContent>
        <ModalHeader>{link ? "Enlace creado" : `Lista por enlace · ${items.length} productos`}</ModalHeader>
        <ModalBody className="gap-3">
          {link ? (
            <>
              <p className="text-sm">Mándale este enlace. Vence en 7 días; la respuesta aparece en Pedidos.</p>
              <Input isReadOnly aria-label="Enlace" value={link} />
              <Button variant="flat" onPress={() => copy(link)}>Copiar enlace</Button>
            </>
          ) : (
            <>
              <Input size="sm" label="Nombre de la lista (ella lo ve)" maxLength={MAX_NAME} value={name ?? title} onValueChange={setName} />
              <div className="flex flex-col gap-2">
                <Input size="sm" label="Unidad en que responde" value={unit} onValueChange={setUnit} />
                <UnitChips value={unit} onPick={setUnit} />
              </div>
              {sections.map((s) => (
                <section key={s}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase text-primary">{s}</h3>
                    <Button
                      size="sm"
                      variant="light"
                      color="danger"
                      onPress={() => useCountDraft.getState().change(Object.fromEntries(items.filter((i) => i.section === s).map((i) => [keyOf(i.links), null])))}
                    >
                      Quitar bloque
                    </Button>
                  </div>
                  <ul>
                    {items.filter((i) => i.section === s).map((i) => (
                      <li key={keyOf(i.links)} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm even:bg-light/5">
                        <span className="min-w-0 flex-1 break-words">{cleanName(i.name)}</span>
                        <span className="text-xs text-soft-light">
                          {BUSINESS_BRANCHES.filter((b) => i.links[b]).map((b) => BUSINESS_BRANCH_MAP[b].title).join(" y ")}
                        </span>
                        <Button isIconOnly size="sm" variant="light" aria-label={`Quitar ${i.name}`} onPress={() => useCountDraft.getState().change({ [keyOf(i.links)]: null })}>
                          <IconX size={16} />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </ModalBody>
        <ModalFooter className="items-center">
          {!link && !ready && <p className="mr-auto text-xs text-soft-light">{salesLaFria.error || salesColon.error || "Cargando las dos tiendas…"}</p>}
          <Button variant="light" onPress={onClose}>Cerrar</Button>
          {!link && (
            <Button color="primary" onPress={create} isLoading={saving} isDisabled={!ready || !items.length || items.length > MAX_COUNT_ITEMS}>
              Crear enlace
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
