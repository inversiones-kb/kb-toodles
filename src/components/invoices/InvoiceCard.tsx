"use client";

import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { categoryName, filterInventory, type InventoryProduct } from "@/utils/inventory.utils";
import { normalizeName } from "@/utils/orders.utils";
import { caretAfter, formatNumber, liveFormat, parseNumber } from "@/utils/number-input";
import { currencyOf, DEFAULT_RATE, type InvoiceCurrency, type InvoiceImport, type InvoiceLine, invoiceIssues, lineState, unitPrice, lineUnit, adnName, ADN_NAME_MAX, refGroups, stripReference } from "@/utils/invoice-import";
import { Autocomplete, AutocompleteItem, Button, Checkbox, Chip, Modal, ModalBody, ModalContent, ModalHeader, Tab, Tabs, useDisclosure } from "@heroui/react";
import { IconAlertTriangle, IconCheck, IconChevronDown, IconLink, IconPlus, IconTrash } from "@tabler/icons-react";
import clsx from "clsx";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

export type InvoiceView = InvoiceImport & { photo_url: string | null };

const BOX = "rounded-lg border border-light/10 bg-light/5 px-2 py-1.5 text-sm outline-none focus:border-primary max-sm:text-base";
const toNum = parseNumber;

/** One color per group of related rows (static class names so Tailwind keeps them). */
const TONES = [
  { box: "border-l-4 border-l-sky-400", text: "text-sky-400", dot: "bg-sky-400" },
  { box: "border-l-4 border-l-amber-400", text: "text-amber-400", dot: "bg-amber-400" },
  { box: "border-l-4 border-l-emerald-400", text: "text-emerald-400", dot: "bg-emerald-400" },
  { box: "border-l-4 border-l-fuchsia-400", text: "text-fuchsia-400", dot: "bg-fuchsia-400" },
  { box: "border-l-4 border-l-orange-400", text: "text-orange-400", dot: "bg-orange-400" },
  { box: "border-l-4 border-l-violet-400", text: "text-violet-400", dot: "bg-violet-400" },
  { box: "border-l-4 border-l-rose-400", text: "text-rose-400", dot: "bg-rose-400" },
  { box: "border-l-4 border-l-lime-400", text: "text-lime-400", dot: "bg-lime-400" },
];
export type SeenElsewhere = { key: string; proveedor: string; numero: string; nombre: string; precio_venta: number | null };
/** What was done with a row like this one in the other store; `here` = that same product in this invoice's store, if it has it. */
export type DoneThere = { key: string; store: string; descripcion: string; detalle: string; code: string | null; name: string; /** Created there for this invoice (not one it already had); null = ADN did not answer. */ isNew: boolean | null; price: number | null; here: { code: string; name: string } | null };
/** The name of a new product without its trailing price code: the same product can carry another P in another invoice. */
const baseName = (n: string) => normalizeName(n.replace(/\s+P\d+(?:\.\d+)?$/i, ""));

const toneOf = (n: number | undefined) => (n == null || n < 0 ? null : TONES[n % TONES.length]);

/** Reference only (not saved): what a dollar amount is worth in pesos at the invoice's rate (nothing for a peso invoice: `rate` is null). */
const copOf = (rate: number | null) => (usd: number | null | undefined) => (usd == null || !rate ? undefined : `≈ ${formatNumber(Math.round(usd * rate))} COP`);

type FieldProps = { /** A small line under the box. */ hint?: string; /** Required and missing: red box and line. */ missing?: boolean; value: string | number | null | undefined; onCommit: (v: string) => void; className?: string; number?: boolean; label?: string; placeholder?: string; /** Tab in an empty box writes the placeholder, ready to edit. */ tabFills?: boolean };

/** A box that commits on blur (typing never re-renders the whole screen). Number boxes group thousands with dots as you type. */
export function Field(props: FieldProps) {
  const v = props.value;
  const shown = props.number ? formatNumber(v == null || v === "" ? null : Number(v)) : v == null ? "" : String(v);
  // Remounts when the saved value changes from outside, so the box never shows stale text.
  return <FieldBox key={shown} {...props} shown={shown} />;
}

function FieldBox({ shown, onCommit, className, number, label, placeholder, hint, missing, tabFills }: FieldProps & { shown: string }) {
  const [text, setText] = useState(shown);
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current != null) ref.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  return (
    <label className={clsx("flex flex-col gap-0.5", className)}>
      {label && <span className="text-[11px] text-soft-light">{label}</span>}
      <input
        ref={ref}
        className={clsx(BOX, missing && "border-danger/70")}
        value={text}
        placeholder={placeholder}
        inputMode={number ? "decimal" : undefined}
        onChange={(e) => {
          if (!number) return setText(e.target.value);
          const at = e.target.selectionStart ?? e.target.value.length;
          const f = liveFormat(e.target.value, (e.nativeEvent as InputEvent).data === "." ? at - 1 : null);
          caret.current = caretAfter(f.text, f.sig(at));
          setText(f.text);
        }}
        onBlur={() => text !== shown && onCommit(text)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Tab" && !e.shiftKey && tabFills && !text && placeholder) {
            e.preventDefault();
            setText(placeholder);
          }
        }}
      />
      {hint && <span className={clsx("text-[11px]", missing ? "text-danger" : "text-soft-light")}>{hint}</span>}
    </label>
  );
}

/** What a product will be once the invoices not yet ordered are loaded: only those whose price or name differ from ADN today. */
type Pending = Map<string, { name: string; price: number; was: number }>;
function pendingChanges(invoices: InvoiceView[], branch: BusinessBranch | null, products?: InventoryProduct[]): Pending {
  const now = new Map((products ?? []).map((p) => [p.code, p]));
  const out: Pending = new Map();
  for (const inv of invoices) {
    if (inv.order_id || inv.branch !== branch) continue;
    for (const l of inv.lineas) {
      const p = l.link && now.get(l.link.code);
      if (!p || (!l.precio_venta && !l.nombre_nuevo)) continue;
      const price = l.precio_venta || p.price;
      const name = l.nombre_nuevo || adnName(p.name, price);
      if (price !== p.price || name !== p.name) out.set(p.code, { name, price, was: p.price });
    }
  }
  return out;
}
const changeNote = (c: { price: number; was: number }) => (c.price !== c.was ? `precio nuevo ${formatNumber(c.price)} (antes ${formatNumber(c.was)})` : "nombre nuevo");

/** Looks the product up in the invoice's store, in a window: opens with the invoice's own words searched, and can be narrowed by stock and department. */
function LinkButton({ changes, branch, products, seed, onPick }: { changes?: Pending; branch: BusinessBranch; products?: InventoryProduct[]; seed: string; onPick: (p: InventoryProduct) => void }) {
  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const [search, setSearch] = useState(seed);
  const [stock, setStock] = useState<"" | "zero" | "some">("");
  const [dept, setDept] = useState("");
  const departments = useMemo(() => [...new Set((products ?? []).map((p) => p.code.slice(0, 2)).filter((d) => /^\d{2}$/.test(d)))].sort(), [products]);
  const filtered = useMemo(() => {
    if (!isOpen || !products) return [];
    if (!search.trim() && !stock && !dept) return [];
    const list = filterInventory(products, { search, category: dept, maxStock: stock === "zero" ? 0 : null });
    return stock === "some" ? list.filter((p) => p.stock > 0) : list;
  }, [isOpen, products, search, stock, dept]);
  const results = filtered.slice(0, 100);
  return (
    <>
      <Button size="sm" variant="flat" color="primary" startContent={<IconLink size={14} />} className="h-7 min-w-0 px-2 text-xs" onPress={onOpen}>
        Vincular
      </Button>
      <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="3xl" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader className="flex flex-col gap-0.5">
            Vincular con un producto de {BUSINESS_BRANCH_MAP[branch].title}
            <span className="text-xs font-normal text-soft-light">Factura: {seed || "sin descripción"}</span>
          </ModalHeader>
          <ModalBody className="gap-3 pb-5">
            <input autoFocus className={BOX} placeholder="Nombre o código" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Checkbox size="sm" isSelected={stock === "zero"} onValueChange={(v) => setStock(v ? "zero" : "")}>
                Sin existencia (0)
              </Checkbox>
              <Checkbox size="sm" isSelected={stock === "some"} onValueChange={(v) => setStock(v ? "some" : "")}>
                Con existencia
              </Checkbox>
              <select aria-label="Departamento" className={BOX} value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">Todos los departamentos</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d} · {categoryName(branch, d)}</option>
                ))}
              </select>
            </div>
            {!products && <p className="text-sm text-soft-light">Cargando productos…</p>}
            {products && !filtered.length && <p className="py-4 text-center text-sm text-soft-light">{search.trim() || stock || dept ? "Sin resultados" : "Escribe algo o elige un filtro."}</p>}
            {!!filtered.length && <p className="text-xs text-soft-light">{filtered.length > 100 ? "Hay más de 100: escribe más palabras para acotar." : `${filtered.length} ${filtered.length === 1 ? "producto" : "productos"}`}</p>}
            <div className="flex flex-col">
              {results.map((p) => (
                <button key={p.code} className="flex cursor-pointer items-baseline gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-light/10" onClick={() => { onPick(p); onClose(); }}>
                  <span className="min-w-0 flex-1">
                    {changes?.get(p.code)?.name ?? p.name}
                    {changes?.has(p.code) && <span className="block text-xs text-warning">En la factura: {changeNote(changes.get(p.code)!)}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-soft-light">{p.code} · hay {p.stock} · {(changes?.get(p.code)?.price ?? p.price).toLocaleString("es-CO")}</span>
                </button>
              ))}
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}

function LineRow({ changes, there, l, i, branch, products, rate, cur, seen, mates, tone, joinOptions, onJoin, onSplit, onChange, onRemove, part = "all" }: { changes?: Pending; there?: DoneThere[]; part?: "all" | "data" | "resolution"; seen?: SeenElsewhere[]; rate: number | null; cur: InvoiceCurrency; mates: number; tone: (typeof TONES)[number] | null; joinOptions: { id: string; label: string }[]; onJoin: (targetId: string) => void; onSplit: () => void; l: InvoiceLine; i: number; branch: BusinessBranch | null; products?: InventoryProduct[]; onChange: (p: Partial<InvoiceLine>) => void; onRemove: () => void }) {
  const state = lineState(l);
  const cop = copOf(rate);
  // What one piece costs when the unit is a bundle (dozen...): the line's unit cost over its pieces.
  const pieces = l.piezas ?? (lineUnit(l) === "doc" ? 12 : null);
  const unitCost = unitPrice(l);
  const perPiece = pieces && unitCost != null ? `c/u ≈ ${formatNumber(Math.round((unitCost / pieces) * 100) / 100)} ${cur}${rate ? ` · ${formatNumber(Math.round((unitCost / pieces) * rate))} COP` : ""}` : undefined;
  // A linked product keeps its current ADN price unless one is typed here.
  const linkedPrice = l.link ? (products ?? []).find((p) => p.code === l.link!.code)?.price : undefined;
  // The departments the app already knows: the first two digits of the store's codes.
  const departments = [...new Set((products ?? []).map((p) => p.code.slice(0, 2)).filter((d) => /^\d{2}$/.test(d)))].sort();
  const mathOff = l.cantidad != null && l.precio_unitario != null && l.total_linea != null && Math.abs(l.cantidad * l.precio_unitario - l.total_linea) > 0.5;
  const venta = (
    <Field label="Venta COP (pieza)" number className="w-36" value={l.precio_venta} missing={l.nuevo && !l.link && !(l.precio_venta && l.precio_venta > 0)} placeholder={linkedPrice ? formatNumber(linkedPrice) : undefined} hint={l.nuevo && !l.link ? (l.precio_venta ? undefined : "Obligatorio: es nuevo") : linkedPrice ? (l.precio_venta ? "Cambia el precio actual" : "Vacío = precio actual en ADN") : undefined} onCommit={(v) => { const price = toNum(v); onChange({ precio_venta: price, ...(l.nuevo && l.nombre ? { nombre: adnName(l.nombre, price) } : {}), ...(l.link && l.nombre_nuevo ? { nombre_nuevo: adnName(l.nombre_nuevo, price ?? linkedPrice) } : {}) }); }} />
  );
  const showData = part !== "resolution";
  const showResolution = part !== "data";
  return (
    <div id={part === "data" ? undefined : `fila-${l.id}`} className={part === "all" ? clsx("scroll-mt-28 flex flex-col gap-2 rounded-xl border p-2.5", tone?.box, state === "doubt" ? "border-warning/60 bg-warning/5" : mathOff ? "border-danger/50" : "border-light/10") : part === "data" ? clsx("flex flex-col gap-2 rounded-lg border p-2", state === "doubt" ? "border-warning/60 bg-warning/5" : mathOff ? "border-danger/50" : "border-light/10") : "scroll-mt-40 flex flex-col gap-2"}>
      {showData && <>
      <div className="flex gap-2">
        <span className="pt-6 text-xs text-soft-light">{i + 1}</span>
        <Field label="Cant." number className="w-16" value={l.cantidad} onCommit={(v) => onChange({ cantidad: toNum(v) })} />
        <Field label="Unidad" className="w-24" value={l.unidad} placeholder="und" onCommit={(v) => onChange({ unidad: v.trim() || null })} />
        <Field label="Descripción en la factura" className="min-w-0 flex-1" value={l.descripcion} onCommit={(v) => onChange({ descripcion: v })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Field hint={cop(unitPrice(l))} label={l.precio_unitario == null && unitPrice(l) != null ? `Costo ${cur} (total ÷ cant.)` : `Costo ${cur}`} number className={l.precio_unitario == null ? "w-40" : "w-24"} value={l.precio_unitario ?? (unitPrice(l) != null ? Math.round(unitPrice(l)! * 100) / 100 : null)} onCommit={(v) => onChange({ precio_unitario: toNum(v) })} />
         <Field hint={cop(l.total_linea)} label={`Costo total ${cur}`} number className="w-32" value={l.total_linea} onCommit={(v) => onChange({ total_linea: toNum(v) })} />
        {lineUnit(l) !== "und" && <Field label="Piezas x unidad" number className="w-40" hint={perPiece} value={l.piezas} placeholder={l.unidad?.toLowerCase().startsWith("doc") ? "12" : "—"} onCommit={(v) => onChange({ piezas: toNum(v) })} />}
        {part === "all" && venta}
        <Button isIconOnly size="sm" variant="light" aria-label={`Quitar línea ${i + 1}`} className="ml-auto self-end" onPress={onRemove}>
          <IconTrash size={16} />
        </Button>
        {part === "data" && (
          <Button size="sm" variant="flat" className="h-7 min-w-0 self-end px-2 text-xs" onPress={onSplit}>
            Separar
          </Button>
        )}
      </div>
      {mathOff && (
        <p className="flex items-center gap-1 text-xs text-danger">
          <IconAlertTriangle size={14} /> {l.cantidad} × {l.precio_unitario} = {Math.round((l.cantidad! * l.precio_unitario!) * 100) / 100}, y el total dice {l.total_linea}.
        </p>
      )}
      {l.dudoso && (
        <div className="flex items-start gap-2 text-xs text-warning">
          <IconAlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">El modelo dudó: {l.nota || "no se lee con seguridad"}</span>
          <Button size="sm" variant={l.revisada ? "solid" : "flat"} color="warning" className="h-6 min-w-0 px-2 text-xs" onPress={() => onChange({ revisada: !l.revisada })}>
            {l.revisada ? "Revisada ✓" : "Ya la revisé"}
          </Button>
        </div>
      )}
      </>}
      {showResolution && <>
      {!!there?.length && (
        <div className="flex flex-col gap-1 rounded-lg border border-primary/40 bg-primary/5 p-2 text-xs">
          <p className="font-medium text-primary">En {there[0].store} se hizo así:</p>
          {there.map((t) => (
            <div key={t.key} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-soft-light">
                «{t.descripcion}» {t.detalle} → <span className="text-light">{t.name}</span>{t.code ? ` · ${t.code}` : ""}
                {t.price ? ` · venta ${formatNumber(t.price)}` : ""}
                {t.isNew != null && <span className={t.isNew ? "ml-1 font-medium text-warning" : "ml-1"}>· {t.isNew ? "se creó nuevo" : "ya existía"}</span>}
              </span>
              {t.here ? (
                l.link?.code === t.here.code ? (
                  <span className="text-success">Ya vinculado</span>
                ) : (
                  <Button size="sm" variant="flat" color="primary" className="h-6 min-w-0 px-2 text-xs" onPress={() => onChange({ link: t.here, nuevo: false, precio_venta: t.price ?? l.precio_venta })}>
                    Usar {t.here.code} de aquí
                  </Button>
                )
              ) : (
                <Button size="sm" variant="flat" color="secondary" className="h-6 min-w-0 px-2 text-xs" onPress={() => onChange({ link: null, nombre_nuevo: null, nuevo: true, nombre: adnName(t.name, t.price), precio_venta: t.price ?? l.precio_venta })}>
                  Crear igual aquí
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {part === "resolution" && venta}
        {l.link ? (
          <Chip size="sm" color="success" variant="flat" onClose={() => onChange({ link: null, nombre_nuevo: null })}>
            {l.link.name} · {l.link.code}
          </Chip>
        ) : l.nuevo ? (
          <>
            <Chip size="sm" color="secondary" variant="flat" onClose={() => onChange({ nuevo: false, departamento: null, nombre: null })}>
              Producto nuevo
            </Chip>
            <Autocomplete aria-label="Departamento del producto nuevo" size="sm" variant="bordered" className="w-64" placeholder={departments.length ? "¿En qué departamento va?" : "Cargando departamentos…"} isDisabled={!departments.length} selectedKey={l.departamento || null} onSelectionChange={(k) => { const d = k == null ? null : String(k); if (d !== (l.departamento || null)) onChange({ departamento: d }); }}>
              {departments.map((d) => (
                <AutocompleteItem key={d}>{`${d} · ${categoryName(branch!, d)}`}</AutocompleteItem>
              ))}
            </Autocomplete>
          </>
        ) : (
          <Chip size="sm" color="default" variant="flat">Sin vincular</Chip>
        )}
        {!l.link && branch && <LinkButton changes={changes} branch={branch} products={products} seed={l.descripcion} onPick={(p) => onChange({ link: { code: p.code, name: p.name }, nuevo: false })} />}
        {!l.link && !l.nuevo && (
          <Button size="sm" variant="flat" startContent={<IconPlus size={14} />} className="h-7 min-w-0 px-2 text-xs" onPress={() => onChange({ nuevo: true, nombre: adnName(stripReference(l.descripcion), l.precio_venta) })}>
            Es nuevo
          </Button>
        )}
        {state === "done" && <IconCheck size={16} className="text-success" />}
        {mates > 0 && part === "all" && <span className={clsx("text-xs font-medium", tone?.text)}>Mismo producto que {mates} {mates === 1 ? "fila más" : "filas más"}</span>}
        {!!joinOptions.length && (
          <Autocomplete aria-label="Mismo producto que otra fila" size="sm" variant="bordered" className="w-72" placeholder="Mismo producto que…" selectedKey={null} onSelectionChange={(k) => k != null && onJoin(String(k))} listboxProps={{ emptyContent: "Sin resultados" }} inputProps={{ classNames: { input: "text-xs" } }} popoverProps={{ classNames: { content: "min-w-[26rem]" } }}>
            {joinOptions.map((o) => (
              <AutocompleteItem key={o.id}>{o.label}</AutocompleteItem>
            ))}
          </Autocomplete>
        )}
      </div>
      {l.link && (
        <Field label="Nombre nuevo en ADN (opcional)" className="w-full" value={l.nombre_nuevo} placeholder={l.link.name} tabFills hint={l.nombre_nuevo ? "Se le cambiará el nombre; la P sigue el precio de venta." : "Vacío = conserva su nombre. Tab copia el actual para editarlo."} onCommit={(v) => onChange({ nombre_nuevo: adnName(v, l.precio_venta ?? linkedPrice) || null })} />
      )}
      {l.nuevo && !l.link && !!seen?.length && (
        <div className="flex flex-col gap-0.5 rounded-lg border border-secondary/40 bg-secondary/5 p-2 text-xs">
          <p className="font-medium text-secondary">Este producto nuevo ya está indicado en otra factura (se crea una sola vez en ADN):</p>
          {seen.map((x) => (
            <p key={x.key} className="text-soft-light">
              {x.proveedor}{x.numero ? ` · n° ${x.numero}` : ""} · {x.nombre}
              {x.precio_venta != null && l.precio_venta != null && x.precio_venta !== l.precio_venta ? <span className="text-warning"> · allá la venta es {formatNumber(x.precio_venta)}, aquí {formatNumber(l.precio_venta)}</span> : x.precio_venta != null ? ` · venta ${formatNumber(x.precio_venta)}` : ""}
            </p>
          ))}
        </div>
      )}
      {l.nuevo && !l.link && (
        <div className="flex flex-col gap-1">
          <Field label="Nombre del producto en ADN" className="w-full" value={l.nombre} placeholder="NOMBRE EN MAYÚSCULAS" onCommit={(v) => onChange({ nombre: adnName(v, l.precio_venta) })} />
          <p className="text-xs text-soft-light">
            {l.precio_venta ? `La P del final sigue el precio de venta (${l.nombre?.length ?? 0}/${ADN_NAME_MAX} caracteres).` : "Pon la venta COP de la pieza y se le agrega la P al final."}
          </p>
        </div>
      )}
      </>}
    </div>
  );
}

/** Rows that are one product of ours, shown as one tile: the product and its sale price once, the supplier's rows inside (closed unless one needs a look). */
function GroupBlock({ members, tone, cur, resolution, children }: { members: InvoiceLine[]; cur: InvoiceCurrency; tone: (typeof TONES)[number] | null; resolution: React.ReactNode; children: React.ReactNode }) {
  const needsLook = members.some((m) => (m.dudoso && !m.revisada) || (m.cantidad != null && m.precio_unitario != null && m.total_linea != null && Math.abs(m.cantidad * m.precio_unitario - m.total_linea) > 0.5));
  const [open, setOpen] = useState(needsLook);
  const unit = lineUnit(members[0]);
  const qty = members.reduce((a, m) => a + (m.cantidad ?? 0), 0);
  const total = members.reduce((a, m) => a + (m.total_linea ?? 0), 0);
  const done = members.every((m) => lineState(m) === "done");
  return (
    <div className={clsx("flex flex-col gap-2 rounded-xl border border-light/10 p-2.5", tone?.box)}>
      <button type="button" className="flex cursor-pointer items-center gap-2 text-left text-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconChevronDown size={16} className={clsx("shrink-0 transition-transform", !open && "-rotate-90")} />
        <span className={clsx("font-medium", tone?.text)}>{members.length} filas del proveedor</span>
        <span className="text-soft-light">· {formatNumber(qty)} {unit} · {cur} {formatNumber(Math.round(total * 100) / 100)}</span>
        {needsLook && <IconAlertTriangle size={14} className="text-warning" aria-label="Alguna fila necesita revisión" />}
        {done && <IconCheck size={16} className="text-success" />}
      </button>
      {resolution}
      {open && <div className="flex flex-col gap-2 border-l border-light/10 pl-2">{children}</div>}
    </div>
  );
}

/** Progress of one order in one store (all the supplier's sheets), pinned while scrolling through them. */
export function OrderProgress({ sheets }: { sheets: InvoiceView[] }) {
  const rows = sheets.flatMap((inv) => {
    const groups = refGroups(inv.lineas);
    return inv.lineas.map((l) => ({ done: lineState(l) === "done", at: groups.find((g) => g.some((x) => x.id === l.id))?.[0].id ?? l.id }));
  });
  const missing = rows.map((r, i) => ({ ...r, n: i + 1 })).filter((r) => !r.done);
  const done = rows.length - missing.length;
  const first = sheets[0];
  const cur = currencyOf(first);
  const total = sheets.reduce((a, s) => a + (s.total_factura ?? 0), 0);
  return (
    <header className="sticky top-0 z-20 flex flex-col gap-1.5 rounded-xl border border-light/10 bg-layer-2 p-2.5 text-sm shadow-lg">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-semibold">{first.proveedor || "Sin proveedor"}</span>
        <span className="text-xs text-soft-light">
          {[first.branch ? BUSINESS_BRANCH_MAP[first.branch].title : "Sin tienda", `${sheets.length} ${sheets.length === 1 ? "hoja" : "hojas"}`, total > 0 && sheets.every((s) => currencyOf(s) === cur) && `${cur} ${formatNumber(Math.round(total * 100) / 100)}`].filter(Boolean).join(" · ")}
        </span>
        <span className={clsx("ml-auto text-xs font-medium", missing.length ? "text-warning" : "text-success")}>
          {done} de {rows.length} resueltas{missing.length ? ` · faltan ${missing.length}` : ""}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-light/10" role="progressbar" aria-label="Líneas resueltas" aria-valuenow={done} aria-valuemin={0} aria-valuemax={rows.length}>
        <div className={clsx("h-full", missing.length ? "bg-warning" : "bg-success")} style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} />
      </div>
      {!!missing.length && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]">
          <span className="shrink-0 text-soft-light">Faltan filas:</span>
          {missing.map((m) => (
            <button key={m.n} type="button" className="shrink-0 cursor-pointer rounded-md bg-light/10 px-1.5 py-0.5 hover:bg-light/20" onClick={() => document.getElementById(`fila-${m.at}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              {m.n}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}

export default function InvoiceCard({ otherRows = [], from = 0, doneThere, inv, catalogs, others, suggest, onRate, onChange }: { /** Rows of the supplier's earlier sheets (same store): numbering goes on from there. */ from?: number; /** Those sheets' rows with their number: also offered in «Mismo producto que…». */ otherRows?: { n: number; l: InvoiceLine }[]; doneThere: (l: InvoiceLine) => DoneThere[]; suggest: (l: InvoiceLine) => Partial<InvoiceLine> | null; others: InvoiceView[]; onRate: (rate: number | null) => void; inv: InvoiceView; catalogs: Partial<Record<BusinessBranch, InventoryProduct[]>>; onChange: (next: InvoiceView) => void }) {
  const issues = invoiceIssues(inv);
  const cur = currencyOf(inv);
  // Pesos per dollar of this invoice; none for a peso invoice (nothing to convert).
  const rate = cur === "USD" ? (inv.tasa === undefined ? DEFAULT_RATE : inv.tasa) : null;
  const cop = copOf(rate);
  const pending = inv.lineas.filter((l) => lineState(l) !== "done").length;
  const set = (p: Partial<InvoiceView>) => onChange({ ...inv, ...p });
  // The same new product named in another invoice of the same store (another supplier, or another day).
  const seenOf = (l: InvoiceLine): SeenElsewhere[] => {
    if (!l.nuevo || l.link || !l.nombre?.trim()) return [];
    const base = baseName(l.nombre);
    return others.flatMap((o) => (o.id === inv.id || o.branch !== inv.branch ? [] : o.lineas.filter((x) => x.nuevo && !x.link && x.nombre?.trim() && baseName(x.nombre) === base).map((x) => ({ key: x.id, proveedor: o.proveedor.replace(/\(.*?\)/g, "").trim() || "sin proveedor", numero: o.numero, nombre: x.nombre!, precio_venta: x.precio_venta ?? null }))));
  };
  // Lines still without an answer that the other store's invoice of the same supplier already answers.
  const suggestions = inv.lineas.flatMap((l) => {
    const r = suggest(l);
    return r ? [{ id: l.id, r }] : [];
  });
  const otherStore = inv.branch ? BUSINESS_BRANCH_MAP[BUSINESS_BRANCHES.find((b) => b !== inv.branch)!].title : "";
  const groups = refGroups(inv.lineas);
  const mateOf = (id: string) => groups.find((g) => g.some((x) => x.id === id));
  // Product, new-product and price answers go to every line of its group (same product, only the supplier's reference changes).
  const SHARED = ["link", "nuevo", "nombre", "departamento", "precio_venta", "nombre_nuevo"];
  const RESOLUTION = ["link", "nuevo", "nombre", "departamento", "precio_venta", "nombre_nuevo"] as const;
  const resolved = (l: InvoiceLine) => !!l.link || (!!l.nuevo && !!l.nombre?.trim());
  const changes = pendingChanges(others, inv.branch, inv.branch ? catalogs[inv.branch] : undefined);
  /** One option per different product already chosen in the invoice (the first row that has it). */
  const joinOptions = (id: string) => {
    const seen = new Set<string>();
    const out: { id: string; label: string }[] = [];
    [...otherRows, ...inv.lineas.map((l, i) => ({ n: from + i + 1, l }))].sort((a, b) => a.n - b.n).forEach(({ n, l }) => {
      if (l.id === id || !resolved(l)) return;
      const key = l.link ? `L${l.link.code}` : `N${l.nombre}|${l.departamento}|${l.precio_venta}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ id: l.id, label: `Fila ${n} · ${l.link ? `${l.link.code} · ${changes.has(l.link.code) ? `${changes.get(l.link.code)!.name} · ${changeNote(changes.get(l.link.code)!)}` : l.link.name}` : `nuevo · ${l.nombre}`}` });
    });
    return out;
  };
  // Joining copies the other product's answer and puts this row (with its whole group) and the other product's rows under one id.
  const join = (id: string, targetId: string) => {
    const here = inv.lineas.find((l) => l.id === targetId);
    const target = here ?? otherRows.find((r) => r.l.id === targetId)?.l;
    if (!target) return;
    const gid = target.grupo && target.grupo !== "-" ? target.grupo : crypto.randomUUID().slice(0, 8);
    const moving = new Set([id, ...(mateOf(id) ?? []).map((x) => x.id)]);
    // A row of another sheet: only its answer is copied here (the order adds up the same product across sheets).
    if (!here) {
      const answer = Object.fromEntries(RESOLUTION.map((k) => [k, target[k] ?? null]));
      return set({ lineas: inv.lineas.map((l) => (moving.has(l.id) ? { ...l, ...answer } : l)) });
    }
    const members = new Set([targetId, ...(mateOf(targetId) ?? []).map((x) => x.id)]);
    const copy = Object.fromEntries(RESOLUTION.map((k) => [k, target[k] ?? null]));
    set({ lineas: inv.lineas.map((l) => (moving.has(l.id) ? { ...l, ...copy, grupo: gid } : members.has(l.id) ? { ...l, grupo: gid } : l)) });
  };
  const split = (id: string) => set({ lineas: inv.lineas.map((l) => (l.id === id ? { ...l, grupo: "-", link: undefined, nuevo: false, nombre: null, departamento: null, precio_venta: null, nombre_nuevo: null } : l)) });
  const setLine = (id: string, p: Partial<InvoiceLine>) => {
    const ids = new Set(SHARED.some((k) => k in p) ? (mateOf(id) ?? []).map((x) => x.id) : []);
    ids.add(id);
    set({ lineas: inv.lineas.map((l) => (ids.has(l.id) ? { ...l, ...(l.id === id ? p : Object.fromEntries(Object.entries(p).filter(([k]) => SHARED.includes(k)))) } : l)) });
  };
  return (
    <div className="grid gap-3 rounded-2xl bg-layer-3 p-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex max-h-[75vh] flex-col gap-2 overflow-auto rounded-xl bg-black/20 p-1 lg:sticky lg:top-24">
        {inv.photo_url ? inv.photo_type === "pdf" ? <iframe title={inv.archivo} src={inv.photo_url} className="h-[70vh] w-full rounded-lg" /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={inv.photo_url} alt={inv.archivo} className="w-full rounded-lg" /> : <p className="p-6 text-center text-sm text-soft-light">No se pudo cargar la foto.</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-soft-light">Tienda</span>
            <select className={BOX} value={inv.branch ?? ""} onChange={(e) => set({ branch: (e.target.value || null) as BusinessBranch | null })}>
              <option value="">¿Cuál?</option>
              {BUSINESS_BRANCHES.map((b) => (
                <option key={b} value={b}>{BUSINESS_BRANCH_MAP[b].title}</option>
              ))}
            </select>
          </label>
          <Field label="Proveedor" className="min-w-40 flex-1" value={inv.proveedor} onCommit={(v) => set({ proveedor: v })} />
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-soft-light">Moneda</span>
            <Tabs aria-label="Moneda de la factura" size="sm" variant="solid" selectedKey={cur} onSelectionChange={(k) => set({ moneda: String(k) })}>
              <Tab key="USD" title="USD" />
              <Tab key="COP" title="Pesos" />
            </Tabs>
          </div>
          {cur === "USD" && <Field label="Pesos por dólar" number className="w-28" value={rate} hint="Igual en las facturas en dólares de este proveedor" onCommit={(v) => onRate(parseNumber(v))} />}
          <Field label="Número" className="w-24" value={inv.numero} onCommit={(v) => set({ numero: v })} />
          <Field label="Fecha" className="w-28" value={inv.fecha} placeholder="AAAA-MM-DD" onCommit={(v) => set({ fecha: v })} />
           <Field hint={cop(inv.total_factura)} label={`Total factura ${cur}`} number className="w-32" value={inv.total_factura} onCommit={(v) => set({ total_factura: toNum(v) })} />
        </div>
        <p className="text-xs text-soft-light">{inv.archivo}</p>
        {inv.comentarios && <p className="rounded-lg bg-light/5 p-2 text-xs text-soft-light">Notas del modelo: {inv.comentarios}</p>}
        {!!issues.length && (
          <div className="rounded-lg border border-danger/50 bg-danger/5 p-2 text-xs text-danger">
            {issues.map((x) => (
              <p key={x}>{x.replace(/^Línea (\d+)/, (_, n) => `Línea ${from + Number(n)}`)}</p>
            ))}
          </div>
        )}
        {!issues.length && <p className="text-xs text-success">Las líneas suman el total de la factura.</p>}
        {!!groups.length && (
          <div className="rounded-lg border border-secondary/40 bg-secondary/5 p-2 text-xs">
            <p className="font-medium">{groups.length} grupos de filas que son el mismo producto</p>
            <p className="text-soft-light">Se proponen solos cuando solo cambia la referencia. Vincula una fila de cada grupo y las demás quedan igual; en el pedido se suman las cantidades. Con «Mismo producto que…» juntas otras filas, o las separas.</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-soft-light">
              {groups.map((g) => (
                <li key={g[0].id} className="flex items-center gap-2 list-none">
                  <span className={clsx("size-2.5 shrink-0 rounded-full", toneOf(groups.indexOf(g))?.dot)} />
                  {g.length} filas · {stripReference(g[0].descripcion)} · {g.reduce((a, x) => a + (x.cantidad ?? 0), 0)} {lineUnit(g[0])}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!!suggestions.length && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-2 text-xs">
            <span className="flex-1">{suggestions.length} {suggestions.length === 1 ? "línea" : "líneas"} sin resolver {suggestions.length === 1 ? "tiene" : "tienen"} su respuesta en la factura de {otherStore} (misma referencia, o mismo texto y precio).</span>
            <Button size="sm" color="primary" onPress={() => set({ lineas: inv.lineas.map((l) => { const s = suggestions.find((x) => x.id === l.id); return s ? { ...l, ...s.r } : l; }) })}>
              Copiar de {otherStore}
            </Button>
          </div>
        )}
        <p className="text-xs text-soft-light">{pending ? `${pending} de ${inv.lineas.length} líneas por resolver` : "Todas las líneas resueltas"}</p>
        <div className="flex flex-col gap-2">
          {inv.lineas.map((l, i) => {
            const g = mateOf(l.id);
            if (g) {
              if (g[0].id !== l.id) return null;
              const tone = toneOf(groups.indexOf(g));
              const idx = (x: InvoiceLine) => inv.lineas.findIndex((y) => y.id === x.id);
              const common = { rate, cur, branch: inv.branch, products: inv.branch ? catalogs[inv.branch] : undefined };
              return (
                <GroupBlock key={`g${g[0].id}`} members={g} tone={tone} cur={cur} resolution={
                  <LineRow part="resolution" changes={changes} there={doneThere(g[0])} seen={seenOf(g[0])} {...common} l={g[0]} i={from + idx(g[0])} mates={g.length - 1} tone={tone} joinOptions={joinOptions(g[0].id)} onJoin={(t) => join(g[0].id, t)} onSplit={() => {}} onChange={(p) => setLine(g[0].id, p)} onRemove={() => {}} />
                  }>
                  {g.map((m) => (
                    <LineRow key={m.id} part="data" {...common} l={m} i={from + idx(m)} mates={g.length - 1} tone={tone} joinOptions={[]} onJoin={() => {}} onSplit={() => split(m.id)} onChange={(p) => setLine(m.id, p)} onRemove={() => set({ lineas: inv.lineas.filter((x) => x.id !== m.id) })} />
                  ))}
                </GroupBlock>
              );
            }
            return (
            <LineRow key={l.id} changes={changes} there={doneThere(l)} rate={rate} cur={cur} seen={seenOf(l)} mates={(mateOf(l.id)?.length ?? 1) - 1} joinOptions={joinOptions(l.id)} onJoin={(t) => join(l.id, t)} onSplit={() => split(l.id)} tone={toneOf(groups.findIndex((g) => g.some((x) => x.id === l.id)))} l={l} i={from + i} branch={inv.branch} products={inv.branch ? catalogs[inv.branch] : undefined} onChange={(p) => setLine(l.id, p)} onRemove={() => set({ lineas: inv.lineas.filter((x) => x.id !== l.id) })} />
            );
          })}
        </div>
        <Button size="sm" variant="flat" startContent={<IconPlus size={14} />} className="self-start" onPress={() => set({ lineas: [...inv.lineas, { id: crypto.randomUUID(), cantidad: null, unidad: null, descripcion: "", precio_unitario: null, total_linea: null }] })}>
          Agregar línea
        </Button>
      </div>
    </div>
  );
}
