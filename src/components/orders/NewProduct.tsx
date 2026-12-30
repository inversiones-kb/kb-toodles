"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import { AMOUNT_FIELD } from "@/components/orders/LineData";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import useInventory, { addToInventory } from "@/hooks/useInventory";
import { forgetLinks } from "@/hooks/useProductLinks";
import { authFetch } from "@/lib/auth-fetch";
import { inBackground } from "@/lib/create-in-background";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { categoryName, filterInventory, type InventoryProduct } from "@/utils/inventory.utils";
import { cleanName } from "@/utils/orders.utils";
import { bareName, setPriceCode } from "@/utils/product-names";
import { Autocomplete, AutocompleteItem, Button, Checkbox, Input, Modal, ModalContent } from "@heroui/react";
import { useEffect, useState } from "react";
import { NumericFormat } from "react-number-format";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

async function send(url: string, method: "POST" | "DELETE", body: unknown) {
  const d = await authFetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  if (!d.success) throw new Error(d.message);
  return d;
}

/** Records that these codes are one product. `notSold`: a store where it was marked as not sold, which goes first. */
export async function linkStores(codes: Partial<Record<BusinessBranch, string>>, notSold?: { from: BusinessBranch; code: string }) {
  if (notSold) await send("/api/product-links", "DELETE", { [notSold.from]: notSold.code });
  await send("/api/product-links", "POST", { links: [{ codes }] });
  forgetLinks();
}

type Side = { on: boolean; dept: string | null; price?: number };

/**
 * A new product in ADN, in one store or both under one name, related at once. With `from`, the same product of one store
 * created in the other. Mounted only while open.
 */
export default function NewProduct({ from, name: typed = "", onClose }: {
  from?: { branch: BusinessBranch; product: InventoryProduct; notSold: boolean };
  name?: string;
  onClose: () => void;
}) {
  const stores = BUSINESS_BRANCHES.filter((b) => b !== from?.branch);
  const catalogs = { "la-fria": useInventory("la-fria").snapshot?.products, colon: useInventory("colon").snapshot?.products };
  const [name, setName] = useState(() => bareName(cleanName(from?.product.name ?? typed)));
  const [price, setPrice] = useState<number | undefined>(from?.product.price);
  /** Only what she changed: the department follows the first one by name, the price is the same. */
  const [sides, setSides] = useState<Partial<Record<BusinessBranch, Partial<Side>>>>({});
  const [next, setNext] = useState<Partial<Record<BusinessBranch, Record<string, string | null>>>>({});
  useEffect(() => {
    BUSINESS_BRANCHES.filter((b) => b !== from?.branch).forEach((b) =>
      authFetch(`/api/orders/inventory/new-code?branch=${b}`)
        .then((r) => r.json())
        .then((d) => d.success && setNext((n) => ({ ...n, [b]: d.codes })))
        .catch(() => {}),
    );
  }, [from?.branch]);

  const departments = (b: BusinessBranch) => [...new Set((catalogs[b] ?? []).map((p) => p.code.slice(0, 2)))].sort().map((key) => ({ key, name: `${key} ${categoryName(b, key)}` }));
  const lead: BusinessBranch | undefined = from?.branch ?? stores[0];
  const leadDept = from ? from.product.code.slice(0, 2) : sides[stores[0]]?.dept;
  const side = (b: BusinessBranch): Side => {
    const s = sides[b] ?? {};
    const same = leadDept && lead !== b ? departments(b).find((d) => categoryName(b, d.key) === categoryName(lead!, leadDept))?.key : undefined;
    return { on: s.on ?? true, dept: s.dept !== undefined ? s.dept : (same ?? null), price: s.price ?? price };
  };
  const change = (b: BusinessBranch, s: Partial<Side>) => setSides((v) => ({ ...v, [b]: { ...v[b], ...s } }));
  const chosen = stores.filter((b) => side(b).on);
  const ready = !!name.trim() && !!chosen.length && chosen.every((b) => side(b).dept && side(b).price);
  // Before making one that can't be deleted: what already answers to that name.
  const similar = chosen.flatMap((b) => (name.trim().length > 3 ? filterInventory(catalogs[b] ?? [], { search: name.trim(), category: "", maxStock: null }).slice(0, 3).map((p) => ({ b, p })) : []));

  // She does not wait: the window closes and the notice follows it.
  const create = () => {
    const wanted = chosen.map((b) => ({ b, ...side(b) }));
    const typedName = name.trim().toUpperCase();
    onClose();
    inBackground(typedName, async () => {
      const codes: Partial<Record<BusinessBranch, string>> = from ? { [from.branch]: from.product.code } : {};
      const done: string[] = [];
      for (const s of wanted) {
        // ponytail: the orders' own route; its id only names who holds the code.
        const d = await send("/api/orders/inventory/new-code", "POST", { branch: s.b, line_id: crypto.randomUUID(), dept: s.dept, name: typedName, price: s.price });
        codes[s.b] = d.code;
        done.push(`${d.existed ? "Ya existía" : "Creado"} en ${BUSINESS_BRANCH_MAP[s.b].title}: ${d.code}`);
        // In every screen at once, searchable and paired.
        addToInventory(s.b, { code: d.code, name: d.name, price: s.price!, stock: 0, entry_date: null, entry_qty: null, supplier: null, supplier_date: null });
      }
      if (Object.keys(codes).length > 1) await linkStores(codes, from?.notSold ? { from: from.branch, code: from.product.code } : undefined);
      return done.join(" · ");
    });
  };

  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="max-h-[90dvh] gap-3 overflow-y-auto p-4">
        <p className="pr-8 text-base">{from ? `Crear en ${BUSINESS_BRANCH_MAP[stores[0]].title}` : "Producto nuevo"}</p>
        {from && <p className="text-xs text-soft-light">El mismo que {from.product.code} de {BUSINESS_BRANCH_MAP[from.branch].title}. Quedan relacionados.</p>}
        <Input label="Nombre" value={name} onValueChange={(v) => setName(v.toUpperCase())} maxLength={72} description="La P se añade al final, según el precio." classNames={{ inputWrapper: AMOUNT_FIELD, input: "max-sm:text-base" }} />
        <NumericFormat customInput={Input} inputMode="numeric" thousandSeparator="." decimalSeparator="," decimalScale={0} allowNegative={false} label="Precio de venta" value={price ?? ""} onValueChange={(v) => setPrice(v.floatValue)} classNames={{ inputWrapper: AMOUNT_FIELD }} />
        {stores.map((b) => {
          const s = side(b);
          const code = s.dept ? next[b]?.[s.dept] : null;
          return (
            <div key={b} className="flex flex-col gap-2 rounded-2xl bg-light/5 p-3">
              {stores.length > 1 && (
                <Checkbox isSelected={s.on} onValueChange={(on) => change(b, { on })}>
                  {BUSINESS_BRANCH_MAP[b].title}
                </Checkbox>
              )}
              {s.on && (
                <>
                  <Autocomplete size="sm" label="Departamento" defaultItems={departments(b)} selectedKey={s.dept} onSelectionChange={(k) => change(b, { dept: k === null ? null : String(k) })}>
                    {(d) => <AutocompleteItem key={d.key}>{d.name}</AutocompleteItem>}
                  </Autocomplete>
                  {(stores.length > 1 || from) && !!price && (
                    <NumericFormat customInput={Input} size="sm" inputMode="numeric" thousandSeparator="." decimalSeparator="," decimalScale={0} allowNegative={false} label={`Precio en ${BUSINESS_BRANCH_MAP[b].title}`} value={s.price ?? ""} onValueChange={(v, source) => { if (source.source === "event") change(b, { price: v.floatValue }); }} classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }} />
                  )}
                  {code && !!s.price && !!name.trim() && (
                    <p className="text-sm">
                      <b className="tabular-nums">{code}</b> · {setPriceCode(name.trim(), s.price).name}
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
        {similar.length > 0 && (
          <div className="rounded-xl bg-warning/10 px-3 py-2 text-xs">
            <p className="text-warning">Ya hay parecidos. Revisa que no sea uno de estos:</p>
            {similar.map(({ b, p }) => (
              <p key={b + p.code}>
                {BUSINESS_BRANCH_MAP[b].title} {p.code} · {p.name} · ${money.format(p.price)}
              </p>
            ))}
          </div>
        )}
        <p className="text-xs text-soft-light">Se crea ya mismo en ADN y no se puede borrar. Sale en la caja cuando se cargue su nota de recepción.</p>
        <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} isDisabled={!ready} onPress={create}>
          {chosen.length === 2 ? "Crear en las dos tiendas" : `Crear en ${BUSINESS_BRANCH_MAP[chosen[0] ?? stores[0]].title}`}
        </Button>
      </ModalContent>
    </Modal>
  );
}
