"use client";

import CostHint from "./CostHint";
import UnitChips from "./UnitChips";
import { FIELD } from "./fieldStyle";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { filterInventory, InventoryProduct } from "@/utils/inventory.utils";
import { CostSuggestion, canonicalUnit, cleanName, costPerPiece, piecesPerUnit, piecesUnknown } from "@/utils/orders.utils";
import { OrderLine } from "@/validations/purchase-order.validations";
import {
  Button,
  Chip,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
  Textarea,
} from "@heroui/react";
import { IconChevronDown, IconPlus, IconTrash } from "@tabler/icons-react";
import clsx from "clsx";
import { useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** A number box that commits on blur; empty means "none". */
function NumField({
  label, value, onCommit, description, placeholder, className,
}: {
  label: string;
  value: number | null | undefined;
  onCommit: (n: number | null) => void;
  description?: string;
  placeholder?: string;
  className?: string;
}) {
  const text = value == null ? "" : String(value);
  return (
    <Input
      key={text}
      label={label}
      labelPlacement="outside"
      placeholder={placeholder ?? "—"}
      size="sm"
      variant="flat"
      inputMode="decimal"
      description={description}
      defaultValue={text}
      className={className}
      classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
      onBlur={(e) => {
        const raw = e.target.value.trim().replace(",", ".");
        if (raw === text) return;
        const n = raw === "" ? null : Number(raw);
        if (n === null || (Number.isFinite(n) && n >= 0)) onCommit(n);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** Finds the product of the other branch by hand (when names don't match). */
function LinkPicker({ branch, products, onPick }: { branch: BusinessBranch; products?: InventoryProduct[]; onPick: (p: InventoryProduct) => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const results = open && search.trim() ? filterInventory(products ?? [], { search, category: "", maxStock: null }).slice(0, 8) : [];
  return (
    <Popover isOpen={open} onOpenChange={setOpen} placement="bottom-start">
      <PopoverTrigger>
        <Button size="sm" variant="flat" startContent={<IconPlus size={14} />} className="h-6 min-w-0 px-2 text-xs">
          Enlazar {BUSINESS_BRANCH_MAP[branch].title}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[90vw] items-stretch gap-2 p-2">
        <Input
          autoFocus
          size="sm"
          placeholder={`Buscar en ${BUSINESS_BRANCH_MAP[branch].title}`}
          value={search}
          onValueChange={setSearch}
          classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
        />
        {!products && <p className="px-1 text-xs text-soft-light">Cargando productos…</p>}
        {results.map((p) => (
          <button
            key={p.code}
            className="cursor-pointer rounded-lg px-2 py-1.5 text-left text-xs hover:bg-light/10"
            onClick={() => {
              onPick(p);
              setOpen(false);
              setSearch("");
            }}
          >
            {p.name} <span className="text-soft-light">· {p.code} · existencia {p.stock}</span>
          </button>
        ))}
        {open && search.trim() && products && !results.length && <p className="px-1 text-xs text-soft-light">Sin resultados</p>}
      </PopoverContent>
    </Popover>
  );
}

export default function LineEditor({
  line, catalogs, searching, suggestion, stock, groups,
}: {
  line: OrderLine;
  catalogs: Partial<Record<BusinessBranch, InventoryProduct[]>>;
  /** Branches whose catalog is still loading (so a missing link may yet be found). */
  searching: Record<BusinessBranch, boolean>;
  /** What the last sent order paid for this product (from the app's memory). */
  suggestion: CostSuggestion | null;
  stock: Partial<Record<BusinessBranch, number>>;
  groups: string[];
}) {
  const { patchLine, removeLine } = useOrderStore.getState();
  const [details, setDetails] = useState(false);
  const patch = (p: Partial<OrderLine>) => patchLine(line.id, p);
  const setQty = (branch: BusinessBranch, n: number | null) => {
    const qty = { ...line.qty };
    if (n && n > 0) qty[branch] = n;
    else delete qty[branch];
    patch({ qty });
  };

  const perPiece = costPerPiece(line);
  const margin = perPiece != null && line.price ? Math.round(((line.price - perPiece) / line.price) * 100) : null;
  const hasMoney = line.cost != null || line.price != null;

  return (
    <div className={"rounded-2xl bg-layer-3 p-3 flex flex-col gap-2"}>
      <div className="flex items-start gap-2">
        {/* Wraps instead of cutting long names; Enter just leaves the field. */}
        <Textarea
          aria-label="Descripción"
          size="sm"
          variant="underlined"
          minRows={1}
          maxRows={3}
          value={line.description}
          placeholder="Descripción del producto"
          onValueChange={(description) => patch({ description })}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
          classNames={{ input: "max-sm:text-base" }}
        />
        <Popover placement="bottom-end">
          <PopoverTrigger>
            <Button isIconOnly size="sm" variant="light" aria-label="Eliminar línea">
              <IconTrash size={18} />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="flex flex-col gap-2 p-3">
            <p className="text-sm">¿Eliminar esta línea?</p>
            <Button size="sm" color="danger" onPress={() => removeLine(line.id)}>
              Eliminar
            </Button>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {BUSINESS_BRANCHES.map((b) => {
          const link = line.links[b];
          return link ? (
            <Chip
              key={b}
              size="sm"
              variant="flat"
              title={link.name}
              onClose={() => patch({ links: { ...line.links, [b]: undefined }, pair_off: true })}
            >
              {BUSINESS_BRANCH_MAP[b].title} · {link.code}
            </Chip>
          ) : searching[b] && !line.pair_off ? (
            // The catalog is still arriving, and the automatic pairing runs once it does.
            <Chip key={b} size="sm" variant="flat" className="text-soft-light" startContent={<Spinner size="sm" color="default" classNames={{ wrapper: "size-3.5" }} />}>
              Buscando en {BUSINESS_BRANCH_MAP[b].title}…
            </Chip>
          ) : (
            <LinkPicker
              key={b}
              branch={b}
              products={catalogs[b]}
              onPick={(p) => patch({ links: { ...line.links, [b]: { code: p.code, name: p.name } } })}
            />
          );
        })}
        {line.links["la-fria"] && line.links.colon && cleanName(line.links["la-fria"].name) !== cleanName(line.links.colon.name) && (
          <span className="text-[11px] text-soft-light">Colón: {cleanName(line.links.colon.name)}</span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 pt-4">
        {BUSINESS_BRANCHES.map((b) => (
          <NumField
            key={b}
            label={BUSINESS_BRANCH_MAP[b].title}
            value={line.qty[b]}
            onCommit={(n) => setQty(b, n)}
            description={line.links[b] ? `Existencia: ${stock[b] ?? "…"}` : "Sin enlace"}
          />
        ))}
        <Input
          label="Unidad"
          labelPlacement="outside"
          size="sm"
          variant="flat"
          value={line.unit}
          onValueChange={(unit) => patch({ unit })}
          classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
        />
      </div>

      <UnitChips value={canonicalUnit(line.unit)} onPick={(unit) => patch({ unit })} />
      {piecesUnknown(line) && (
        <p className="text-xs text-warning">
          No sé cuántas piezas son «{line.unit || "sin unidad"}»: no se descontará de los mínimos. Elige «und» o indica las piezas por {line.unit || "unidad"} en «Costo, precio y notas».
        </p>
      )}

      <button
        type="button"
        onClick={() => setDetails(!details)}
        className="flex cursor-pointer flex-wrap items-center gap-x-1 self-start text-left text-xs text-soft-light hover:text-light"
      >
        <IconChevronDown size={14} className={clsx("transition-transform", { "rotate-180": details })} />
        Costo, precio y notas
        {!details && hasMoney && (
          <span className="basis-full pl-[18px] text-light">
            {line.cost != null && `costo ${money.format(line.cost)}`}
            {line.price != null && ` · precio ${money.format(line.price)}`}
          </span>
        )}
      </button>

      {suggestion && line.cost == null && (
        <CostHint
          s={suggestion}
          unit={line.unit}
          onUse={() => patch({ cost: suggestion.cost, pieces_per_unit: line.pieces_per_unit ?? suggestion.pieces ?? undefined })}
        />
      )}

      {details && (
        <div className="grid grid-cols-2 gap-2 pt-4 sm:grid-cols-4">
          <NumField label={`Costo por ${line.unit || "unidad"}`} value={line.cost} onCommit={(cost) => patch({ cost })} />
          <NumField
            label={`Piezas por ${line.unit || "unidad"}`}
            value={line.pieces_per_unit}
            placeholder={canonicalUnit(line.unit) === "doc" ? "12" : "—"}
            onCommit={(pieces_per_unit) => patch({ pieces_per_unit })}
          />
          <NumField label="Precio de venta (pieza)" value={line.price} onCommit={(price) => patch({ price })} />
          <Input
            label="Bloque"
            labelPlacement="outside"
            size="sm"
            variant="flat"
            list="order-groups"
            value={line.group}
            onValueChange={(group) => patch({ group })}
            classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
          />
          <Input
            label="Nota para el proveedor"
            labelPlacement="outside"
            size="sm"
            variant="flat"
            value={line.note}
            onValueChange={(note) => patch({ note })}
            className="col-span-2 sm:col-span-4"
            classNames={{ inputWrapper: FIELD, input: "max-sm:text-base", label: "text-xs" }}
          />
          {perPiece != null && (
            <p className="col-span-2 text-xs text-soft-light sm:col-span-4">
              Costo por pieza ≈ ${money.format(perPiece)}
              {margin != null && ` · margen ${margin}% sobre el precio`}
              {!line.pieces_per_unit && piecesPerUnit(line) ? " (docena = 12)" : ""}
            </p>
          )}
        </div>
      )}
      <datalist id="order-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
    </div>
  );
}
