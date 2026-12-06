"use client";

import CardTitle from "@/components/home/CardTitle";
import BulkOrder from "@/components/orders/BulkOrder";
import OrderBar from "@/components/orders/OrderBar";
import QtyInput, { Pairing } from "@/components/orders/QtyInput";
import useInventory from "@/hooks/useInventory";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import { categoryLabel, filterInventory } from "@/utils/inventory.utils";
import { useMemoryStore } from "@/store/memoryStore";
import { buildNameIndex, twinOf } from "@/utils/orders.utils";
import {
  Button,
  Input,
  Pagination,
  Select,
  SelectItem,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { IconPackages, IconRefresh, IconSearch } from "@tabler/icons-react";
import clsx from "clsx";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

const PAGE_SIZE = 50;

// Phone list and desktop table are different markup: mount only the one in use (halves the rows).
const WIDE = "(min-width: 640px)";
const useIsWide = () =>
  useSyncExternalStore(
    (cb) => (window.matchMedia(WIDE).addEventListener("change", cb), () => window.matchMedia(WIDE).removeEventListener("change", cb)),
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
const STOCK_FILTERS = [
  { key: "all", label: "Todo el stock", max: null },
  { key: "out", label: "Agotados", max: 0 },
  { key: "3", label: "Hasta 3", max: 3 },
  { key: "10", label: "Hasta 10", max: 10 },
];

const formatStock = (n: number) => moneyFormatter.format(n).replace(/,00$/, "");
const formatDate = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Owns its own text, so typing never re-renders the table; the page is told only after a pause
 * (or when the box is cleared).
 */
function SearchBox({ onSearch }: { onSearch: (value: string) => void }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => onSearch(text), 200);
    return () => clearTimeout(t);
    // onSearch only sets state in the parent: its identity doesn't matter.
  }, [text]);
  return (
    <Input
      aria-label="Buscar producto"
      className="max-sm:col-span-2"
      // 16px: iOS Safari zooms the page when focusing smaller text.
      classNames={{ input: "max-sm:text-base" }}
      placeholder="Buscar por nombre o código"
      startContent={<IconSearch size={16} />}
      value={text}
      onValueChange={setText}
      isClearable
    />
  );
}

export default function InventoryPage() {
  const branch = useParams().branch as BusinessBranch;
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [stockKey, setStockKey] = useState("all");
  const [page, setPage] = useState(1);

  const wide = useIsWide();
  const [bulkOpen, setBulkOpen] = useState(false);

  // The other branch's catalog lets each row show its stock and order it in the same tap.
  const otherBranch = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const otherInv = useInventory(otherBranch);
  const otherProducts = otherInv.snapshot?.products;
  // What earlier sent orders taught us (manual links, units, last costs...).
  const memory = useMemoryStore((s) => s.byBranch);
  useEffect(() => {
    useMemoryStore.getState().load();
  }, []);

  const products = snapshot?.products ?? [];
  const categories = useMemo(
    () =>
      [...new Set(products.map((p) => p.code.slice(0, 2)))]
        .sort()
        .map((id) => ({ key: id, label: categoryLabel(branch, id) })),
    [snapshot, branch],
  );
  const filtered = useMemo(
    () =>
      filterInventory(products, {
        search,
        category,
        maxStock: STOCK_FILTERS.find((f) => f.key === stockKey)!.max,
      }),
    [snapshot, search, category, stockKey],
  );
  const pairing = useMemo<Pairing>(() => {
    const ownIndex = buildNameIndex(products);
    const otherIndex = buildNameIndex(otherProducts ?? []);
    const otherByCode = new Map((otherProducts ?? []).map((p) => [p.code, p]));
    return {
      other: otherBranch,
      products: otherProducts,
      loading: !otherProducts && !otherInv.error,
      otherByCode,
      memoryOf: (b, code) => memory[b]?.[code],
      // A link remembered from a sent order beats guessing by name.
      twinFor: (p) => {
        const known = memory[branch]?.[p.code]?.link;
        if (known) return otherByCode.get(known.code) ?? null;
        return twinOf(p, ownIndex, otherIndex);
      },
    };
  }, [snapshot, otherProducts, otherInv.error, otherBranch, memory, branch]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconPackages}
          title="Inventario"
          endContent={
            <Button size="sm" variant="flat" onPress={refresh} isLoading={isLoading} startContent={!isLoading && <IconRefresh size={16} />}>
              Actualizar
            </Button>
          }
        />

        <div className="grid grid-cols-2 gap-2 sm:flex">
          <SearchBox
            onSearch={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <Select
            aria-label="Categoría"
            popoverProps={{ classNames: { content: "max-sm:min-w-60" } }}
            placeholder="Categorías"
            className="sm:max-w-64"
            selectedKeys={category ? [category] : []}
            onSelectionChange={(keys) => {
              setCategory(String(Array.from(keys)[0] ?? ""));
              setPage(1);
            }}
            items={categories}
          >
            {(c) => <SelectItem key={c.key}>{c.label}</SelectItem>}
          </Select>
          <Select
            aria-label="Existencia"
            className="sm:max-w-56"
            selectedKeys={[stockKey]}
            disallowEmptySelection
            onSelectionChange={(keys) => {
              setStockKey(String(Array.from(keys)[0]));
              setPage(1);
            }}
            items={STOCK_FILTERS}
          >
            {(f) => <SelectItem key={f.key}>{f.label}</SelectItem>}
          </Select>
        </div>

        <OrderBar />

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}.{snapshot ? " Se muestran los últimos datos cargados." : ""}
          </p>
        )}
        {snapshot && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-soft-light">
              {numberFormatter.format(filtered.length)} de {numberFormatter.format(products.length)} productos · datos de las{" "}
              {new Date(snapshot.at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}
            </p>
            {/* Only with a search or filter on: ordering the whole catalog by accident is never the intent. */}
            {filtered.length > 0 && filtered.length < products.length && (
              <Button size="sm" variant="flat" color="primary" onPress={() => setBulkOpen(true)}>
                Pedir estos {numberFormatter.format(filtered.length)} productos
              </Button>
            )}
          </div>
        )}

        {/* isolate: HeroUI paints stripes at z -10, which would fall behind the card. */}
        <div key={currentPage} className="isolate flex-1 min-h-0 overflow-auto">
          {/* Phones: six columns don't fit, so each product is a stacked row. */}
          {!wide && (
          <ul className="sm:hidden" aria-label="Inventario de la sucursal">
            {rows.map((p) => (
              <li key={p.code} className="flex gap-3 rounded-lg px-2 py-2.5 even:bg-light/5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm break-words">{p.name}</p>
                  <p className="text-xs text-soft-light">
                    {p.code} · <span className="text-light">$ {numberFormatter.format(p.price)}</span>
                  </p>
                  {p.entry_date && (
                    <p className="text-xs text-soft-light">
                      Entrada {formatDate(p.entry_date)} ({numberFormatter.format(p.entry_qty!)})
                    </p>
                  )}
                  {p.supplier && (
                    <p className="text-xs text-soft-light break-words">
                      {p.supplier} ({formatDate(p.supplier_date!)})
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="text-right">
                    <p className={clsx("text-lg leading-tight", { "text-danger font-semibold": p.stock <= 0 })}>
                      {formatStock(p.stock)}
                    </p>
                    <p className="text-[10px] text-soft-light">existencia</p>
                  </div>
                  <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
                </div>
              </li>
            ))}
          </ul>
          )}
          {!wide && !rows.length && (
            <div className="sm:hidden flex justify-center py-10 text-sm text-soft-light">
              {isLoading ? <Spinner label="Consultando la sucursal..." /> : "Sin productos"}
            </div>
          )}

          {wide && (
          <Table
            className="max-sm:hidden"
            aria-label="Inventario de la sucursal"
            removeWrapper
            isHeaderSticky
            isStriped
            classNames={{ td: "group-hover/tr:bg-primary/15 first:rounded-l-lg last:rounded-r-lg" }}
          >
            <TableHeader>
              <TableColumn>Código</TableColumn>
              <TableColumn>Producto</TableColumn>
              <TableColumn align="end">Existencia</TableColumn>
              <TableColumn align="end">Precio (COP)</TableColumn>
              <TableColumn>Última entrada</TableColumn>
              <TableColumn>Último proveedor</TableColumn>
              <TableColumn align="end">Pedir</TableColumn>
            </TableHeader>
            <TableBody
              items={rows}
              isLoading={isLoading && !snapshot}
              loadingContent={<Spinner label="Consultando la sucursal..." />}
              emptyContent={isLoading ? " " : "Sin productos"}
            >
              {(p) => (
                <TableRow key={p.code}>
                  <TableCell>{p.code}</TableCell>
                  <TableCell>{p.name}</TableCell>
                  <TableCell className={clsx("text-right", { "text-danger font-semibold": p.stock <= 0 })}>
                    {formatStock(p.stock)}
                  </TableCell>
                  <TableCell className="text-right">{numberFormatter.format(p.price)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {p.entry_date ? `${formatDate(p.entry_date)} (${numberFormatter.format(p.entry_qty!)})` : "--"}
                  </TableCell>
                  <TableCell>{p.supplier ? `${p.supplier} (${formatDate(p.supplier_date!)})` : "--"}</TableCell>
                  <TableCell>
                    <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          )}
        </div>

        <BulkOrder isOpen={bulkOpen} onClose={() => setBulkOpen(false)} branch={branch} items={filtered} pairing={pairing} />

        {pages > 1 && (
          <>
            <Pagination className="self-center max-sm:hidden" total={pages} page={currentPage} onChange={setPage} showControls />
            <div className="flex items-center justify-between sm:hidden">
              <Button variant="flat" isDisabled={currentPage === 1} onPress={() => setPage(currentPage - 1)}>
                Anterior
              </Button>
              <p className="text-xs text-soft-light">
                Página {currentPage} de {pages}
              </p>
              <Button variant="flat" isDisabled={currentPage === pages} onPress={() => setPage(currentPage + 1)}>
                Siguiente
              </Button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
