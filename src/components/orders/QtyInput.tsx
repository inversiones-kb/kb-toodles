"use client";

import CostHint from "./CostHint";
import UnitChips from "./UnitChips";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { categoryName, filterInventory, InventoryProduct } from "@/utils/inventory.utils";
import type { ProductMemory } from "@/types/productMemory.types";
import { canonicalUnit, cleanName, costSuggestion, DEFAULT_UNIT, formatQty, parseQty } from "@/utils/orders.utils";
import { Input, Popover, PopoverContent, PopoverTrigger } from "@heroui/react";
import clsx from "clsx";
import { useState } from "react";
import { toast } from "sonner";

const num = (s: string) => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
};
const FIELD = "border border-light/10 bg-light/5 shadow-none group-data-[focus=true]:border-primary";

/** What the panel needs to offer the same product of the other branch. */
export type Pairing = {
  other: BusinessBranch;
  products?: InventoryProduct[];
  loading: boolean;
  /** The same product in the other branch: remembered link first, else identical name. */
  twinFor: (p: { code: string; name: string }) => InventoryProduct | null;
  /** The other branch's product from a remembered link (stock may be unknown). */
  otherByCode: Map<string, InventoryProduct>;
  memoryOf: (branch: BusinessBranch, code: string) => ProductMemory | undefined;
};

type Form = { qty: Record<BusinessBranch, string>; unit: string; pieces: string; cost: string; price: string };

/**
 * The one way to order a product from the inventory: tap the button, type the quantity, Enter.
 * The same panel shows the product's stock in both branches and takes a quantity for each, plus
 * what the supplier's rep says (pieces per bundle, bundle cost, sale price).
 */
export default function QtyInput({
  branch, code, name, price, stock, pairing,
}: {
  branch: BusinessBranch; code: string; name: string; price: number; stock: number; pairing: Pairing;
}) {
  const { other } = pairing;
  const line = useOrderStore((s) => s.order?.lines.find((l) => l.links[branch]?.code === code));
  const also = useOrderStore((s) => s.draftIndex[`${branch}:${code}`]);
  const qty = line?.qty[branch];
  const otherQty = line?.qty[other];

  const mem = pairing.memoryOf(branch, code);
  const supplier = useOrderStore((s) => s.order?.supplier ?? "");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Rows are many: the popover machinery only mounts after the first tap.
  const [armed, setArmed] = useState(false);
  const [side, setSide] = useState<"left" | "bottom">("left");
  const [twin, setTwin] = useState<InventoryProduct | null>(null);
  const [lookup, setLookup] = useState("");
  const [f, setF] = useState<Form>({ qty: { "la-fria": "", colon: "" }, unit: DEFAULT_UNIT, pieces: "", cost: "", price: "" });
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  /** The same product in the other branch: its linked one, else the one with an identical name. */
  const findTwin = () => {
    const linked = line?.links[other];
    if (linked) return pairing.otherByCode.get(linked.code) ?? ({ code: linked.code, name: linked.name, stock: NaN, price: 0 } as InventoryProduct);
    if (line?.pair_off) return null;
    return pairing.twinFor({ code, name });
  };

  const onOpenChange = (o: boolean) => {
    if (o) {
      setSide(window.matchMedia("(min-width: 640px)").matches ? "left" : "bottom");
      setTwin(findTwin());
      setLookup("");
      setF({
        qty: { [branch]: qty ? String(qty) : "", [other]: otherQty ? String(otherQty) : "" } as Record<BusinessBranch, string>,
        // What the product usually is (remembered), else the last unit used for anything.
        unit: line?.unit ?? mem?.unit ?? localStorage.getItem("orderLastUnit") ?? DEFAULT_UNIT,
        pieces: line?.pieces_per_unit
          ? String(line.pieces_per_unit)
          : String(costSuggestion(mem, supplier)?.pieces ?? mem?.pieces_per_unit ?? ""),
        cost: line?.cost != null ? String(line.cost) : "",
        // The sale price is already in ADN, so it only needs touching when it changes.
        price: String(line?.price ?? price),
      });
    }
    setOpen(o);
  };

  const remove = () => {
    if (line) useOrderStore.getState().removeLine(line.id);
    setOpen(false);
  };

  const save = async () => {
    if (saving) return;
    const here = { branch, code, name, group: categoryName(branch, code.slice(0, 2)) };
    const there = twin && { branch: other, code: twin.code, name: twin.name, group: here.group };
    let unit: string | undefined;
    const entries: { p: typeof here; qty: number | null }[] = [];
    for (const [b, p] of [[branch, here], [other, there]] as const) {
      const text = f.qty[b].trim();
      if (!p) {
        if (text) return toast.error(`Elige primero el producto de ${BUSINESS_BRANCH_MAP[b].title}`);
        continue;
      }
      // "10" or "10 paq": a unit typed with the quantity wins over the chips.
      const parsed = text ? parseQty(text) : null;
      if (text && !parsed) return toast.error("Escribe la cantidad, por ejemplo 10 o 6 doc");
      unit ??= parsed?.unit;
      entries.push({ p, qty: parsed?.qty ?? null });
    }
    if (entries.every((e) => !e.qty)) {
      if (!line) return toast.error("Escribe la cantidad a pedir");
      return remove();
    }
    // The first product of an order also creates the draft on the server, which can take a moment.
    setSaving(true);
    try {
      const store = useOrderStore.getState();
      await store.setProductQtys(entries, unit ?? (f.unit.trim() || DEFAULT_UNIT));
      const saved = useOrderStore.getState().order?.lines.find((l) => l.links[branch]?.code === code);
      if (saved) store.patchLine(saved.id, { pieces_per_unit: num(f.pieces), cost: num(f.cost), price: num(f.price) });
      setOpen(false);
    } catch {
      toast.error("No se pudo agregar al pedido. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const enter = (e: React.KeyboardEvent) => e.key === "Enter" && save();
  const box = (label: string, key: "pieces" | "cost" | "price", placeholder = "—") => (
    <Input
      label={label}
      labelPlacement="outside"
      size="sm"
      variant="flat"
      inputMode="decimal"
      placeholder={placeholder}
      value={f[key]}
      onValueChange={(v) => set({ [key]: v })}
      onKeyDown={enter}
      classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
    />
  );

  const suggestion = costSuggestion(mem, supplier);
  const lastQty = (m: ProductMemory | undefined) => (m?.last?.qty ? ` · última vez: ${m.last.qty}` : "");
  const stockText = (n: number | undefined) => (n === undefined ? "…" : Number.isNaN(n) ? "—" : String(n));
  /** One branch's quantity box, with its stock under it so she can decide on the spot. */
  const qtyBox = (b: BusinessBranch, stockOf: number | undefined, enabled: boolean, last: string) => (
    <Input
      autoFocus={b === branch}
      label={BUSINESS_BRANCH_MAP[b].title}
      labelPlacement="outside"
      size="sm"
      variant="flat"
      inputMode="text"
      placeholder={enabled ? "—" : ""}
      isDisabled={!enabled}
      description={`Existencia: ${stockText(stockOf)}${last}`}
      value={f.qty[b]}
      onValueChange={(v) => setF((x) => ({ ...x, qty: { ...x.qty, [b]: v } }))}
      onKeyDown={enter}
      classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
    />
  );

  const results =
    !twin && lookup.trim() ? filterInventory(pairing.products ?? [], { search: lookup, category: "", maxStock: null }).slice(0, 5) : [];

  const hasDetails = line?.cost != null || !!line?.pieces_per_unit;
  const trigger = (
    <button
      type="button"
      aria-label={`Pedir ${name}`}
      onClick={armed ? undefined : () => (setArmed(true), onOpenChange(true))}
      className={clsx(
        "relative h-8 w-24 cursor-pointer rounded-full border px-2 text-sm font-medium transition-colors max-sm:text-base",
        qty ? "border-primary/40 bg-primary/15 text-primary hover:bg-primary/20" : "border-light/10 bg-light/5 text-soft-light hover:bg-light/10",
      )}
    >
      {qty ? formatQty(qty, line!.unit) : "+ Pedir"}
      {hasDetails && <span title="Con costo o piezas" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />}
    </button>
  );

  return (
    <div className="flex flex-col items-end gap-0.5">
      {armed ? (
        <Popover isOpen={open} onOpenChange={onOpenChange} placement={side} shouldFlip containerPadding={12}>
          <PopoverTrigger>{trigger}</PopoverTrigger>
          <PopoverContent className="max-h-[calc(100vh-1.5rem)] w-80 items-stretch gap-3 overflow-y-auto p-3 max-sm:w-[calc(100vw-2rem)]">
            <p className="line-clamp-2 text-xs text-soft-light">{name}</p>
            <div className="grid grid-cols-2 gap-3 pt-3">
              {BUSINESS_BRANCHES.map((b) => {
                if (b === branch) return <div key={b}>{qtyBox(b, stock, true, lastQty(mem))}</div>;
                return (
                  <div key={b}>
                    {qtyBox(b, twin ? twin.stock : pairing.loading ? undefined : NaN, !!twin, twin ? lastQty(pairing.memoryOf(other, twin.code)) : "")}
                  </div>
                );
              })}
            </div>
            {!twin && (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-soft-light">
                  {pairing.loading
                    ? `Buscando en ${BUSINESS_BRANCH_MAP[other].title}…`
                    : `No encontré este producto en ${BUSINESS_BRANCH_MAP[other].title}. ¿Quieres buscarlo?`}
                </p>
                {!pairing.loading && (
                  <Input
                    size="sm"
                    variant="flat"
                    placeholder={`Buscar en ${BUSINESS_BRANCH_MAP[other].title}`}
                    value={lookup}
                    onValueChange={setLookup}
                    classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
                  />
                )}
                {results.map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    className="cursor-pointer rounded-lg px-2 py-1.5 text-left text-xs hover:bg-light/10"
                    onClick={() => {
                      setTwin(p);
                      setLookup("");
                    }}
                  >
                    {cleanName(p.name)} <span className="text-soft-light">· {p.code} · existencia {p.stock}</span>
                  </button>
                ))}
              </div>
            )}
            <Input
              label="Unidad"
              labelPlacement="outside"
              size="sm"
              variant="flat"
              value={f.unit}
              onValueChange={(unit) => set({ unit })}
              onKeyDown={enter}
              classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
              className="pt-3"
            />
            <UnitChips value={f.unit} onPick={(unit) => set({ unit })} />
            <div className="grid grid-cols-2 gap-3 pt-3">
              {box(`Piezas por ${f.unit || "unidad"}`, "pieces", canonicalUnit(f.unit) === "doc" ? "12" : "—")}
              {box(`Costo por ${f.unit || "unidad"}`, "cost")}
            </div>
            {suggestion && num(f.cost) !== suggestion.cost && (
              <CostHint
                s={suggestion}
                unit={f.unit}
                onUse={() =>
                  setF((x) => ({
                    ...x,
                    cost: suggestion.cost != null ? String(suggestion.cost) : x.cost,
                    pieces: x.pieces.trim() === "" && suggestion.pieces != null ? String(suggestion.pieces) : x.pieces,
                  }))
                }
              />
            )}
            {box("Precio de venta (pieza)", "price")}
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary font-medium text-white disabled:cursor-wait disabled:opacity-70 max-sm:h-10"
            >
              {saving && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
              {saving ? "Guardando…" : "Guardar"}
            </button>
            {line && (
              <button type="button" onClick={remove} className="cursor-pointer self-center text-xs text-danger hover:underline">
                Quitar del pedido
              </button>
            )}
          </PopoverContent>
        </Popover>
      ) : (
        trigger
      )}
      {otherQty ? (
        <p className="text-[10px] text-soft-light">
          {BUSINESS_BRANCH_MAP[other].title}: {otherQty}
        </p>
      ) : null}
      {also && (
        <p className="max-w-28 truncate text-[10px] text-warning sm:max-w-44" title={`También está en: ${also.join(", ")}`}>
          también en {also.join(", ")}
        </p>
      )}
    </div>
  );
}
