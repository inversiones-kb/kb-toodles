"use client";

import UnitChips from "./UnitChips";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { categoryName, InventoryProduct } from "@/utils/inventory.utils";
import { canonicalUnit, cleanName, DEFAULT_UNIT } from "@/utils/orders.utils";
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { Pairing } from "./QtyInput";

const MAX = 100;
const num = (s: string) => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n;
};
const BOX = "h-8 w-16 rounded-lg border border-light/10 bg-light/5 px-2 text-center text-sm outline-none focus:border-primary disabled:opacity-40 max-sm:text-base";

type Row = { on: boolean; here: string; there: string };

/** Orders everything the current search/filter shows, after she reviews the list. */
export default function BulkOrder({
  isOpen, onClose, branch, items, pairing, suggest,
}: {
  isOpen: boolean; onClose: () => void; branch: BusinessBranch; items: InventoryProduct[]; pairing: Pairing;
  /** Units still missing to reach the desired stock, by product code (only the ones that need some). */
  suggest?: Record<string, number>;
}) {
  const { other } = pairing;
  const lines = useOrderStore((s) => s.order?.lines);
  const shown = useMemo(() => items.slice(0, MAX), [items]);
  const twins = useMemo(() => shown.map((p) => pairing.twinFor(p)), [shown, pairing]);
  const inOrder = useMemo(
    () => shown.map((p) => lines?.find((l) => l.links[branch]?.code === p.code)),
    [shown, lines, branch],
  );

  // Rows start unchecked when the product is already in the order, so nothing gets overwritten by accident.
  const [rows, setRows] = useState<Row[]>([]);
  const [allHere, setAllHere] = useState("");
  const [allThere, setAllThere] = useState("");
  const [unit, setUnit] = useState(DEFAULT_UNIT);
  const [cost, setCost] = useState("");
  const [saving, setSaving] = useState(false);
  const [initFor, setInitFor] = useState<unknown>(null);
  // Each opening starts clean: forget the last one when the modal closes.
  if (!isOpen && initFor !== null) setInitFor(null);
  if (isOpen && initFor !== shown) {
    setInitFor(shown);
    setRows(shown.map((_, i) => ({ on: !inOrder[i], here: "", there: "" })));
    setAllHere("");
    setAllThere("");
    setUnit(localStorage.getItem("orderLastUnit") ?? DEFAULT_UNIT);
    setCost("");
  }

  // The suggestion is in single units; the order's unit may hold many (a dozen, a bundle).
  const perUnit = (code: string) => pairing.memoryOf(branch, code)?.pieces_per_unit ?? (canonicalUnit(unit) === "doc" ? 12 : 1);
  const suggested = (code: string) => {
    const need = suggest?.[code];
    return need ? Math.ceil(need / perUnit(code)) : null;
  };
  const fillSuggested = () =>
    setRows((r) => r.map((x, i) => {
      const q = shown[i] ? suggested(shown[i].code) : null;
      return q ? { ...x, here: String(q), on: true } : x;
    }));

  const patch = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const fillAll = (which: "here" | "there", v: string) => {
    (which === "here" ? setAllHere : setAllThere)(v);
    setRows((r) => r.map((x, i) => (which === "there" && !twins[i] ? x : { ...x, [which]: v })));
  };

  const chosen = rows.flatMap((r, i) => {
    if (!r.on || !shown[i]) return [];
    const group = categoryName(branch, shown[i].code.slice(0, 2));
    const a = num(r.here);
    const b = twins[i] ? num(r.there) : null;
    const entries = [
      ...(a ? [{ p: { branch, code: shown[i].code, name: shown[i].name, group }, qty: a }] : []),
      ...(b ? [{ p: { branch: other, code: twins[i]!.code, name: twins[i]!.name, group }, qty: b }] : []),
    ];
    return entries.length ? [entries] : [];
  });

  const apply = async () => {
    if (!chosen.length || saving) return;
    setSaving(true);
    try {
      const store = useOrderStore.getState();
      const before = await store.setManyQtys(chosen, unit.trim() || DEFAULT_UNIT, num(cost));
      toast.success(`${chosen.length} ${chosen.length === 1 ? "producto agregado" : "productos agregados"} al pedido`, {
        duration: 12000,
        action: { label: "Deshacer", onClick: () => useOrderStore.getState().setLines(before) },
      });
      onClose();
    } catch {
      toast.error("No se pudo agregar al pedido. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="3xl" scrollBehavior="inside" classNames={{ base: "max-sm:m-2" }}>
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          Pedir {items.length} {items.length === 1 ? "producto" : "productos"}
          {items.length > MAX && (
            <span className="text-xs font-normal text-warning">
              Solo se muestran los primeros {MAX}. Afina la búsqueda para ver el resto.
            </span>
          )}
        </ModalHeader>
        <ModalBody className="gap-3">
          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-light/5 p-3">
            <label className="flex flex-col gap-1 text-xs">
              Cantidad en {BUSINESS_BRANCH_MAP[branch].title}, para todos
              <input className={BOX} inputMode="decimal" value={allHere} onChange={(e) => fillAll("here", e.target.value)} placeholder="—" />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              En {BUSINESS_BRANCH_MAP[other].title}
              <input className={BOX} inputMode="decimal" value={allThere} onChange={(e) => fillAll("there", e.target.value)} placeholder="—" />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              Unidad
              <input className={clsx(BOX, "w-24")} value={unit} onChange={(e) => setUnit(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              Costo por {unit || "unidad"} (opcional)
              <input className={clsx(BOX, "w-28")} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="—" />
            </label>
            <div className="basis-full">
              <UnitChips value={unit} onPick={setUnit} />
            </div>
            {suggest && (
              <div className="basis-full flex flex-wrap items-center gap-2">
                <Button size="sm" variant="flat" color="primary" onPress={fillSuggested}>
                  Completar hasta el deseado
                </Button>
                <span className="text-xs text-soft-light">
                  Llena la cantidad de {BUSINESS_BRANCH_MAP[branch].title} con lo que falta (en {unit.trim() || "unidades"}); la puedes cambiar fila por fila.
                </span>
              </div>
            )}
          </div>

          <ul className="flex flex-col">
            {shown.map((p, i) => {
              const r = rows[i];
              if (!r) return null;
              const twin = twins[i];
              const already = inOrder[i];
              return (
                <li key={p.code} className={clsx("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 even:bg-light/5", !r.on && "opacity-60")}>
                  <input
                    type="checkbox"
                    aria-label={`Incluir ${p.name}`}
                    checked={r.on}
                    onChange={(e) => patch(i, { on: e.target.checked })}
                    className="size-4 cursor-pointer accent-[var(--color-primary,#e11d74)]"
                  />
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm break-words">{cleanName(p.name)}</p>
                    <p className="text-xs text-soft-light">
                      {p.code} · existencia {p.stock}
                      {twin ? ` · ${BUSINESS_BRANCH_MAP[other].title}: ${twin.stock}` : ""}
                      {already ? ` · ya en el pedido (${already.qty[branch] ?? 0})` : ""}
                      {suggest?.[p.code] ? ` · faltan ${suggest[p.code]} und para el deseado` : ""}
                    </p>
                  </div>
                  <input
                    aria-label={`Cantidad en ${BUSINESS_BRANCH_MAP[branch].title}`}
                    className={BOX}
                    inputMode="decimal"
                    placeholder={BUSINESS_BRANCH_MAP[branch].title}
                    value={r.here}
                    onChange={(e) => patch(i, { here: e.target.value, on: true })}
                  />
                  <input
                    aria-label={`Cantidad en ${BUSINESS_BRANCH_MAP[other].title}`}
                    className={BOX}
                    inputMode="decimal"
                    placeholder={twin ? BUSINESS_BRANCH_MAP[other].title : "sin par"}
                    disabled={!twin}
                    value={r.there}
                    onChange={(e) => patch(i, { there: e.target.value, on: true })}
                  />
                </li>
              );
            })}
          </ul>
        </ModalBody>
        <ModalFooter className="items-center justify-between">
          <p className="text-xs text-soft-light">
            {chosen.length ? `Se agregarán ${chosen.length} ${chosen.length === 1 ? "línea" : "líneas"}` : "Escribe una cantidad para los productos que quieras pedir"}
          </p>
          <div className="flex gap-2">
            <Button variant="light" onPress={onClose}>Cancelar</Button>
            <Button color="primary" isDisabled={!chosen.length} isLoading={saving} onPress={apply}>
              Agregar al pedido
            </Button>
          </div>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
