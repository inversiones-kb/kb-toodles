"use client";

import { changeInAdn } from "@/components/orders/AdnEdit";
import { FIELD } from "@/components/orders/fieldStyle";
import { SHEET } from "@/components/reception/sheet";
import useInventory, { addToInventory } from "@/hooks/useInventory";
import { learnFromInvoice } from "@/lib/learn-invoice";
import { linePieces } from "@/utils/invoice-match";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { categoryName, filterInventory } from "@/utils/inventory.utils";
import { DEFAULT_RATE } from "@/utils/invoice-import";
import { CREATES_IN_ADN } from "@/utils/new-products";
import { MARKUP, matchWords } from "@/utils/product-match";
import { canonicalUnit, cleanName, piecesPerUnit } from "@/utils/orders.utils";
import { setPriceCode } from "@/utils/product-names";
import { inBackground, markCreating, useCreating } from "@/lib/create-in-background";
import NameSync from "@/components/orders/NameSync";
import { OrderLine } from "@/validations/purchase-order.validations";
import { Autocomplete, AutocompleteItem, Button, Input, type InputProps, Modal, ModalContent, Tab, Tabs } from "@heroui/react";
import { IconBarcode, IconPlus, IconReceipt, IconTag } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { NumericFormat, type NumericFormatProps } from "react-number-format";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

type Field = "code" | "cost" | "price";

/** What ADN needs from a line and it does not have yet. */
export const missingData = (l: OrderLine, b: BusinessBranch): Field[] => [...(l.links[b] ? [] : ["code" as const]), ...(l.cost == null ? ["cost" as const] : []), ...(l.price || (l.links[b] && !l.is_new?.[b]) ? [] : ["price" as const])];


/** Finds the product in the store's inventory, or creates it (or holds its code) if it is new. Mounted only while open. */
export function CodeSheet({ line: l, branch: b, initialSearch = "", cost, single, price, current, startNew = false, onPick, onClose, onQueued }: { /** The product is being created for this order's row: it gets its code by itself. */ onQueued?: () => void; /** Opens on the new-product form. */ startNew?: boolean; line: Pick<OrderLine, "id" | "description">; branch: BusinessBranch; initialSearch?: string; /** What one costs, to compare with the sale prices in the list. */ cost?: string; /** Cost of one single piece, when known: products sold for less are flagged. */ single?: number | null; /** The sale price the line already has. */ price?: number | null; /** The product it has now, shown first. */ current?: { code: string; name: string }; /** `price`: the one a product was just created with. */ onPick: (code: string, name: string, fresh: boolean, price?: number) => void; onClose: () => void }) {
  const { snapshot, error } = useInventory(b);
  const products = snapshot?.products ?? [];
  const found = products.find((p) => p.code === current?.code);
  // Singular words, as the inventory writes them: the invoice's "relojes" would find nothing.
  const [search, setSearch] = useState(() => (/^\d+$/.test(initialSearch) ? initialSearch : matchWords(initialSearch).join(" ")));
  const [isNew, setIsNew] = useState(startNew);
  const [dept, setDept] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Priced as this cost would sell goes first.
  const off = (price: number) => (single && price > 0 ? Math.abs(Math.log(price / (single * MARKUP))) : single ? 99 : 0);
  // ponytail: 60 rows at most on a phone; typing one more word narrows it.
  const results = search.trim() ? filterInventory(products, { search, category: "", maxStock: null }).sort((x, y) => off(x.price) - off(y.price)).slice(0, 60) : [];
  const departments = [...new Set(products.map((p) => p.code.slice(0, 2)))].sort().map((key) => ({ key, name: `${key} ${categoryName(b, key)}` }));
  /** A new product's name as it will be in ADN: hers to correct before the code is held. */
  const [newName, setNewName] = useState(() => cleanName(l.description).toUpperCase());
  const creates = CREATES_IN_ADN.includes(b);
  const [sale, setSale] = useState(price ?? undefined);
  // The code each department would give next, asked once when she says it is new: it can be told to the store right away.
  const [next, setNext] = useState<Record<string, string | null>>();
  useEffect(() => {
    if (!isNew) return;
    let live = true;
    authFetch(`/api/orders/${useOrderStore.getState().order!.id}/new-code?branch=${b}`)
      .then((r) => r.json())
      .then((d) => live && d.success && setNext(d.codes))
      .catch(() => {});
    return () => void (live = false);
  }, [b, isNew]);
  const link = (code: string, name: string, fresh: boolean, sold?: number) => {
    onPick(code, name, fresh, sold);
    onClose();
  };
  /** A row of the order gets its product by itself once ADN has it: nothing to wait for here. */
  const createLater = (orderId: string, name: string, price: number) => {
    const key = `${l.id}:${b}`;
    onClose();
    onQueued?.();
    markCreating(key, name);
    inBackground(name, async () => {
      markCreating(key, name);
      try {
        const d = await authFetch(`/api/orders/${orderId}/new-code`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch: b, line_id: l.id, dept, name, price }) }).then((r) => r.json());
        if (!d.success) throw new Error(d.message);
        addToInventory(b, { code: d.code, name: d.name, price, stock: 0, entry_date: null, entry_qty: null, supplier: null, supplier_date: null });
        const store = useOrderStore.getState();
        const line = store.order?.id === orderId ? store.order.lines.find((x) => x.id === l.id) : undefined;
        if (!line) return `Creado en ADN: ${d.code}. Vuelve al pedido y elígelo en su fila.`;
        store.patchLine(line.id, { links: { ...line.links, [b]: { code: d.code, name: d.name } }, is_new: { ...line.is_new, [b]: true }, suggested: { ...line.suggested, [b]: false }, price });
        learnFromInvoice(orderId, line, b, { code: d.code, name: d.name });
        return `${d.existed ? "Ya existía en ADN" : "Creado en ADN"}: ${d.code} ${d.name}`;
      } finally {
        markCreating(key);
      }
    });
  };
  const reserve = async () => {
    const order = useOrderStore.getState().order;
    if (creates && order?.lines.some((x) => x.id === l.id)) return createLater(order.id, newName.trim().toUpperCase(), sale!);
    setBusy(true);
    try {
      const orderId = useOrderStore.getState().order!.id;
      const name = newName.trim().toUpperCase();
      const d = await authFetch(`/api/orders/${orderId}/new-code`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch: b, line_id: l.id, dept, name, ...(creates ? { price: sale } : {}) }) }).then((r) => r.json());
      if (!d.success) return toast.error(d.message);
      if (creates) {
        addToInventory(b, { code: d.code, name: d.name, price: sale!, stock: 0, entry_date: null, entry_qty: null, supplier: null, supplier_date: null });
        toast.success(d.existed ? `Ya existía en ADN: ${d.code}` : `Creado en ADN: ${d.code} ${d.name}`);
      }
      link(d.code, d.name, true, creates ? sale : undefined);
    } catch {
      toast.error("Error de red");
    } finally {
      setBusy(false);
    }
  };
  return (
    // A fixed height: the list changes with every letter and the sheet must not move.
    <Modal isOpen onClose={onClose} {...SHEET} classNames={{ ...SHEET.classNames, base: `${SHEET.classNames.base} h-[90dvh] sm:h-[80dvh]` }}>
      <ModalContent className="gap-3 overflow-y-auto p-4">
        <div className="pr-8">
          <p className="text-base">{cleanName(l.description) || "Agregar producto"}</p>
          <p className="text-xs text-soft-light">Código en {BUSINESS_BRANCH_MAP[b].title}</p>
          {cost && <p className="mt-1 inline-block rounded-md bg-light/10 px-2 py-0.5 text-sm font-medium">{cost}</p>}
        </div>
        {current && !isNew && (
          <div className="rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm">
            <span className="block">{found?.name ?? current.name}</span>
            <span className="text-xs text-soft-light">
              {current.code}
              {found && ` · venta $${money.format(found.price)} · existencia ${found.stock}`}
            </span>
          </div>
        )}
        {isNew ? (
          <>
            <Input label="Nombre del producto" value={newName} onValueChange={setNewName} description={creates && !!sale && !!newName.trim() ? setPriceCode(newName.trim().toUpperCase(), sale).name : undefined} classNames={{ inputWrapper: AMOUNT_FIELD, input: "text-base uppercase" }} />
            <Autocomplete label="Departamento" description={dept ? (next ? next[dept] && `Código ${next[dept]}` : "Buscando código…") : undefined} defaultItems={departments} selectedKey={dept} onSelectionChange={(k) => setDept(k === null ? null : String(k))}>
              {(d) => <AutocompleteItem key={d.key}>{d.name}</AutocompleteItem>}
            </Autocomplete>
            {creates && (
              <>
                <Amount label="Precio de venta" startContent="$" value={sale ?? ""} onValueChange={(v) => setSale(v.floatValue)} classNames={{ inputWrapper: FIELD, input: "text-base" }} />
                <p className="text-xs text-soft-light">Se crea ya mismo y no se puede borrar. Sale en la caja cuando se cargue su nota de recepción.</p>
              </>
            )}
            <Button color="success" className="h-12 shrink-0" isDisabled={!dept || !newName.trim() || (creates && !sale)} isLoading={busy} onPress={reserve}>
              {creates ? "Crear en ADN" : "Reservar código nuevo"}
            </Button>
            <Button variant="light" onPress={() => setIsNew(false)}>
              Volver a buscar
            </Button>
          </>
        ) : (
          <>
            <Input placeholder="Buscar por nombre o código" value={search} onValueChange={setSearch} isClearable classNames={{ inputWrapper: FIELD, input: "text-base" }} />
            {!snapshot && <p className="text-xs text-soft-light">{error ?? "Cargando productos…"}</p>}
            <div className="flex min-h-40 flex-1 flex-col gap-1 overflow-y-auto">
              {results.map((p) => (
                <button key={p.code} type="button" className="shrink-0 rounded-xl bg-light/5 px-3 py-2 text-left text-sm" onClick={() => link(p.code, p.name, false)}>
                  <span className="block">{p.name}</span>
                  <span className="text-xs text-soft-light">
                    {p.code} · venta ${money.format(p.price)} · existencia {p.stock}
                  </span>
                  {!!single && p.price < single && <span className="mt-1 block w-fit rounded-md bg-warning/15 px-2 py-0.5 text-xs text-warning">Se vende por menos del costo</span>}
                </button>
              ))}
              {!!search.trim() && !!snapshot && !results.length && <p className="text-xs text-soft-light">Sin resultados</p>}
            </div>
            <Button variant="flat" className="h-12 shrink-0" onPress={() => setIsNew(true)}>
              Es un producto nuevo
            </Button>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

const RATE_KEY = "usd_cop_rate";

/** A boxed amount that groups its thousands by itself. */
export const Amount = (props: NumericFormatProps<InputProps>) => (
  <NumericFormat<InputProps> customInput={Input} inputMode="decimal" thousandSeparator="." decimalSeparator="," decimalScale={2} allowNegative={false} {...props} />
);

// One focus mark only: the field's own border, without HeroUI's second ring.
export const AMOUNT_FIELD = `${FIELD} group-data-[focus-visible=true]:ring-0 group-data-[focus-visible=true]:ring-offset-0`;

/** Asks an amount in pesos; with `dollars` she may type it in dollars and it is converted with the rate shown. */
function AmountSheet({ title, unit, name, dollars, rows, value, onSave, onAdn, onClose }: { title: string; unit: string; name: string; dollars?: boolean; rows: (pesos: number | undefined) => [string, number | string | undefined][]; value: number | null | undefined; onSave: (n: number) => void; /** An existing product: its price in ADN today, and how to change it there now. */ onAdn?: { price: number; change: (n: number) => Promise<boolean> }; onClose: () => void }) {
  const [currency, setCurrency] = useState<"COP" | "USD">("COP");
  const [typed, setTyped] = useState(value ?? undefined);
  // This order's rate; on an order without one, the last used on this phone.
  const [rate, setRate] = useState<number | undefined>(() => useOrderStore.getState().order?.usd_rate || Number(localStorage.getItem(RATE_KEY)) || DEFAULT_RATE);
  const n = currency === "COP" ? typed : typed === undefined || !rate ? undefined : Math.round(typed * rate);
  const save = () => {
    if (n === undefined) return;
    if (currency === "USD" && rate) {
      localStorage.setItem(RATE_KEY, String(rate));
      useOrderStore.getState().patchOrder({ usd_rate: rate });
    }
    onSave(n);
    onClose();
  };
  const toAdn = () => {
    void onAdn!.change(n!);
    onClose();
  };
  const enter = (e: React.KeyboardEvent) => e.key === "Enter" && save();
  const result = rows(n);
  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="gap-3 p-4">
        <div className="pr-8">
          <p className="text-base">
            {title} <span className="rounded-lg bg-light/15 px-2 py-0.5 font-semibold">{unit}</span>
          </p>
          <p className="text-xs text-soft-light">{name}</p>
        </div>
        {dollars && (
          <Tabs aria-label="Moneda" fullWidth size="sm" selectedKey={currency} onSelectionChange={(k) => { setCurrency(k as "COP" | "USD"); setTyped(k === "COP" ? (value ?? undefined) : undefined); }}>
            <Tab key="COP" title="Pesos" />
            <Tab key="USD" title="Dólares" />
          </Tabs>
        )}
        <div className="flex gap-2">
          <Amount key={currency} autoFocus className="min-w-0 flex-1" aria-label={`${title} ${unit}`} startContent={currency === "COP" ? "$" : "US$"} value={typed ?? ""} onValueChange={(v) => setTyped(v.floatValue)} onKeyDown={enter} classNames={{ inputWrapper: `h-14 ${AMOUNT_FIELD}`, input: "text-xl" }} />
          {currency === "USD" && <Amount aria-label="Pesos por dólar" label="Tasa" value={rate ?? ""} onValueChange={(v) => setRate(v.floatValue)} onKeyDown={enter} className="w-28" classNames={{ inputWrapper: `h-14 ${AMOUNT_FIELD}` }} />}
        </div>
        <dl className="flex flex-col gap-1 rounded-2xl bg-light/5 px-4 py-3">
          {result.map(([label, v]) => (
            <div key={label} className="flex items-baseline justify-between gap-3">
              <dt className="text-sm text-soft-light">{label}</dt>
              <dd className={`text-lg ${v === undefined ? "text-soft-light" : typeof v === "string" && v.startsWith("−") ? "text-warning" : ""}`}>{typeof v === "string" ? v : `$${money.format(v ?? 0)}`}</dd>
            </div>
          ))}
        </dl>
        {onAdn ? (
          <>
            <Button color="success" className="h-12 shrink-0" isDisabled={!n || n === onAdn.price} onPress={toAdn}>
              Cambiar en ADN ya
            </Button>
            <p className="text-center text-xs text-soft-light">Cambia el precio y la P ahora, también para lo que ya hay en la tienda.</p>
            <Button variant="flat" className="h-12 shrink-0" isDisabled={n === undefined} onPress={save}>
              Guardar en el pedido
            </Button>
          </>
        ) : (
          <Button color="success" className="h-12" isDisabled={n === undefined} onPress={save}>
            Guardar
          </Button>
        )}
      </ModalContent>
    </Modal>
  );
}

/** Code, cost and sale price of a line: tap one to fix it; what is missing stands out. */
export default function LineData({ line: l, branch: b, noSync }: { line: OrderLine; branch: BusinessBranch; /** The screen already offers to even out the two stores. */ noSync?: boolean }) {
  const [open, setOpen] = useState<Field | null>(null);
  // Three boxes of the same size in one low row: an icon says which is which; a missing one asks to be added.
  const chip = (Icon: typeof IconTag, label: string, field: Field, text: string | null) => (
    <Button variant="flat" color={text ? "default" : "warning"} className="h-9 min-w-0 gap-1 px-1" aria-label={text ? `${label}: ${text}` : `Falta ${label.toLowerCase()}`} onPress={() => setOpen(field)}>
      {text ? <Icon size={16} className="shrink-0 opacity-60" /> : <IconPlus size={16} className="shrink-0" />}
      <span className="truncate text-sm">{text ?? label}</span>
    </Button>
  );
  const unit = l.unit || "unidad";
  const per = piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);
  const split = !!per && per > 1;
  // What the sheet shows under what she types. The same rows from the start (empty ones read $0), so nothing jumps.
  const costRows = (pesos: number | undefined): [string, number | undefined][] => [[`Por ${unit}`, pesos], ...(split ? [["Por und", pesos === undefined ? undefined : pesos / per!] as [string, number | undefined]] : [])];
  // The sale price is always in pesos: under it, what one unit cost and what it leaves (margin over the price, as in the order editor).
  const unitCost = l.cost != null && per ? l.cost / per : null;
  const gain = (price: number | undefined) => {
    if (unitCost === null) return "?";
    if (!price) return undefined;
    const profit = price - unitCost;
    return `${profit < 0 ? "−" : ""}$${money.format(Math.abs(profit))} · ${Math.round((profit / price) * 100)}%`;
  };
  const patch = (change: Partial<OrderLine>) => useOrderStore.getState().patchLine(l.id, change);
  // What ADN says of its code: the name to recognize it by, and the price when the line has none of its own.
  const { snapshot } = useInventory(b);
  const link = l.links[b];
  const inAdn = link && snapshot?.products.find((p) => p.code === link.code);
  // What she just changed in ADN, over the inventory loaded before.
  const [edited, setEdited] = useState<{ code: string; name: string; price: number }>();
  const now = edited && edited.code === link?.code ? edited : inAdn;
  const adnName = link && (now?.name ?? link.name);
  const sale = l.price || now?.price;
  const priceRows = (price: number | undefined): [string, number | string | undefined][] => [
    l.cost == null ? ["Costo por und", "Sin costo"] : per ? ["Costo por und", l.cost / per] : [`Costo por ${unit}`, l.cost],
    ["Ganancia", gain(price)],
    ...(now ? [["En ADN hoy", now.price] as [string, number]] : []),
  ];
  const onAdn = link && now ? {
    price: now.price,
    change: (price: number) => changeInAdn(b, link.code, { name: now.name, price: now.price }, { name: setPriceCode(now.name, price).name, price }, (got) => {
      setEdited({ code: link.code, ...got });
      patch({ price: got.price, links: { ...l.links, [b]: { code: link.code, name: got.name } } });
    }),
  } : undefined;
  const close = () => setOpen(null);
  const creating = useCreating((s) => s.pending[`${l.id}:${b}`]);
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {adnName && adnName !== cleanName(l.description) && <p className="col-span-3 text-xs text-soft-light">{adnName}</p>}
      {chip(IconBarcode, "Código", "code", creating ? "Creando…" : l.links[b] ? `${l.is_new?.[b] ? "Nuevo " : ""}${l.links[b]!.code}` : null)}
      {chip(IconReceipt, "Costo", "cost", l.cost == null ? null : split ? `$${money.format(l.cost / per!)} c/u` : `$${money.format(l.cost)}`)}
      {chip(IconTag, "Venta", "price", sale ? `$${money.format(sale)}` : null)}
      {/* The chip says one piece, which is what compares with the sale price; here, what the invoice charges. */}
      {split && l.cost != null && <p className="col-span-3 text-xs text-soft-light">Factura: ${money.format(l.cost)} por {unit} de {per}</p>}
      {!noSync && <NameSync line={l} branch={b} className="col-span-3" />}
      {open === "code" && <CodeSheet line={l} branch={b} current={link} price={sale} single={l.cost && linePieces(l) ? l.cost / linePieces(l)! : null} cost={l.cost ? `Costo $${money.format(l.cost)} /${l.unit || "und"}` : undefined} onClose={close} onPick={(code, name, fresh, price) => {
        useOrderStore.getState().patchLine(l.id, { links: { ...l.links, [b]: { code, name } }, is_new: { ...l.is_new, [b]: fresh }, suggested: { ...l.suggested, [b]: false }, ...(price ? { price } : {}) });
        learnFromInvoice(useOrderStore.getState().order!.id, l, b, { code, name });
      }} />}
      {open === "cost" && <AmountSheet title="Costo por" unit={unit} dollars name={cleanName(l.description)} rows={costRows} value={l.cost} onSave={(cost) => patch({ cost })} onClose={close} />}
      {open === "price" && <AmountSheet title="Precio de venta por" unit="und" rows={priceRows} name={cleanName(l.description)} value={sale} onAdn={onAdn} onSave={(price) => patch({ price })} onClose={close} />}
    </div>
  );
}
