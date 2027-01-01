"use client";

import CardTitle from "@/components/home/CardTitle";
import BulkOrder from "@/components/orders/BulkOrder";
import CountBar from "@/components/orders/CountBar";
import CountToggle, { CountAddAll } from "@/components/orders/CountToggle";
import OrderBar from "@/components/orders/OrderBar";
import SearchBox from "@/components/orders/SearchBox";
import ProductStats, { StatsTarget } from "@/components/orders/ProductStats";
import QtyInput from "@/components/orders/QtyInput";
import useIsWide from "@/hooks/useIsWide";
import usePairing from "@/hooks/usePairing";
import { LinkSheet } from "@/components/orders/LoadedProducts";
import NewProduct, { linkStores } from "@/components/orders/NewProduct";
import useProductLinks from "@/hooks/useProductLinks";
import { linkedTo } from "@/utils/link-index";
import { toast } from "sonner";
import AliasSheet from "@/components/inventory/AliasSheet";
import useInventory from "@/hooks/useInventory";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import { categoryLabel, filterInventory, InventoryProduct, mergeStores, StoreRow } from "@/utils/inventory.utils";
import {
  Button,
  Chip,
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
import { IconPackages, IconPlus, IconRefresh } from "@tabler/icons-react";
import clsx from "clsx";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

const PAGE_SIZE = 50;

const STOCK_FILTERS = [
  { key: "all", label: "Todo el stock", max: null },
  { key: "out", label: "Agotados", max: 0 },
  { key: "3", label: "Hasta 3", max: 3 },
  { key: "10", label: "Hasta 10", max: 10 },
];

const formatStock = (n: number) => moneyFormatter.format(n).replace(/,00$/, "");
const formatDate = (iso: string) => iso.split("-").reverse().join("/");

/** One store's stock of the row's product, to compare at a glance. */
function Stock({ product, loading }: { product: InventoryProduct | null; loading: boolean }) {
  if (!product) return <span className="text-xs text-soft-light">{loading ? "…" : "—"}</span>;
  return (
    <span className={clsx({ "text-danger font-semibold": product.stock <= 0 })} title={`${product.code} · ${product.name}`}>
      {formatStock(product.stock)}
    </span>
  );
}

/** One price; both, highlighted, when the stores sell it at different ones. */
function Price({ here, there }: StoreRow) {
  if (here && there && here.price !== there.price) {
    return (
      <span className="whitespace-nowrap text-warning" title="Precio distinto en cada tienda (en el orden de las columnas)">
        {numberFormatter.format(here.price)} / {numberFormatter.format(there.price)}
      </span>
    );
  }
  return <>{numberFormatter.format((here ?? there)!.price)}</>;
}

/** Both stores' catalogs as one list; the store on screen only decides which comes first. */
export default function InventoryPage() {
  const branch = useParams().branch as BusinessBranch;
  const other = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const own = useInventory(branch);
  const theirs = useInventory(other);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [stockKey, setStockKey] = useState("all");
  const [store, setStore] = useState<BusinessBranch | "both">("both");
  const [page, setPage] = useState(1);

  const wide = useIsWide();
  const [statsFor, setStatsFor] = useState<{ branch: BusinessBranch; product: StatsTarget; sides: Partial<Record<BusinessBranch, StatsTarget | null>> } | null>(null);
  const [bulk, setBulk] = useState<BusinessBranch | null>(null);

  const products = own.snapshot?.products;
  const otherProducts = theirs.snapshot?.products;
  // One pairing seen from each store: ordering a product only the other one sells needs theirs.
  const pairing = usePairing(branch, products);
  const otherPairing = usePairing(other, otherProducts);
  const all = useMemo(() => mergeStores(products ?? [], otherProducts ?? [], pairing.twinFor), [products, otherProducts, pairing]);
  const categories = useMemo(
    () =>
      [...new Set(all.map((r) => (r.here ?? r.there)!.code.slice(0, 2)))]
        .sort()
        .map((id) => ({ key: id, label: categoryLabel(branch, id) })),
    [all, branch],
  );
  const filtered = useMemo(() => {
    const max = STOCK_FILTERS.find((f) => f.key === stockKey)!.max;
    const lists = [products ?? [], otherProducts ?? []];
    const matching = (criteria: Parameters<typeof filterInventory>[1]) => new Set(lists.flatMap((l) => filterInventory(l, criteria)));
    // The search finds a product by either store's name; the stock filter looks at the chosen store(s).
    const found = matching({ search, category, maxStock: null });
    const low = max === null ? null : matching({ search: "", category: "", maxStock: max });
    return all.filter((r) => {
      const sides = [r.here, r.there].filter((p) => p !== null);
      const counted = store === "both" ? sides : [store === branch ? r.here : r.there].filter((p) => p !== null);
      return counted.length > 0 && sides.some((p) => found.has(p)) && (!low || counted.some((p) => low.has(p)));
    });
  }, [all, products, otherProducts, search, category, stockKey, store, branch]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  // New row objects whenever the data or the pairing changes: the table keeps the cells of an item it already drew.
  const rows = useMemo(
    () =>
      filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((r) => {
        // With one store chosen the row speaks for it: its code, name, price and order.
        const at = store !== "both" ? store : r.here ? branch : other;
        return {
          ...r,
          id: r.here ? r.here.code : `${other}-${r.there!.code}`,
          // The product, store and pairing that ordering and the list act on.
          p: (at === branch ? r.here : r.there)!,
          at,
          with: at === branch ? pairing : otherPairing,
        };
      }),
    [filtered, currentPage, store, branch, other, pairing, otherPairing],
  );
  // Bulk actions work on one store's products at a time.
  const mine = useMemo(() => (store === other ? [] : filtered.flatMap((r) => (r.here ? [r.here] : []))), [filtered, store, other]);
  const onlyThere = useMemo(
    () => filtered.flatMap((r) => (r.there && (store === other || !r.here) ? [r.there] : [])),
    [filtered, store, other],
  );
  const isLoading = own.isLoading || theirs.isLoading;
  const pick = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const actions = (r: (typeof rows)[number]) => (
    <>
      <CountToggle branch={r.at} product={r.p} pairing={r.with} search={search} />
      <QtyInput branch={r.at} code={r.p.code} name={r.p.name} price={r.p.price} stock={r.p.stock} pairing={r.with} />
    </>
  );
  const [naming, setNaming] = useState<{ branch: BusinessBranch; product: InventoryProduct } | null>(null);
  const [relating, setRelating] = useState<{ branch: BusinessBranch; product: InventoryProduct } | null>(null);
  const links = useProductLinks();
  /** The new-product form: empty, or the same product of one store to make in the other. */
  const [creating, setCreating] = useState<{ from?: { branch: BusinessBranch; product: InventoryProduct; notSold: boolean } } | null>(null);
  /** The same product in the other store, chosen by her. */
  const relate = async (from: BusinessBranch, code: string, to: string) => {
    const there = from === branch ? other : branch;
    setRelating(null);
    try {
      // Marked before as not sold there: that goes first.
      await linkStores({ [from]: code, [there]: to }, links && linkedTo(links, from, code, there) === null ? { from, code } : undefined);
      toast.success("Relación guardada");
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "No se pudo guardar");
    }
  };
  const nameButton = (r: (typeof rows)[number]) => (
    <>
      <button type="button" className="cursor-pointer text-left text-sm break-words hover:underline" onClick={() => setStatsFor({ branch: r.at, product: r.p, sides: { [branch]: r.here, [other]: r.there } })}>
        {r.p.name}
      </button>
      {/* Only once both catalogs are in: before that nothing has a twin yet. */}
      {(!r.here || !r.there) && products && otherProducts && (
        <Chip as="button" type="button" size="sm" variant="flat" color="warning" className="ml-2 h-5 cursor-pointer align-middle text-[10px]" onClick={() => setRelating({ branch: r.at, product: r.p })}>
          Solo {BUSINESS_BRANCH_MAP[r.at].title} · Relacionar
        </Chip>
      )}
      <button type="button" className="block cursor-pointer text-left text-xs text-soft-light hover:underline" onClick={() => setNaming({ branch: r.at, product: r.p })}>
        {r.p.aliases ? `También: ${r.p.aliases.join(", ")}` : "+ Otro nombre"}
      </button>
    </>
  );

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconPackages}
          title="Inventario"
          endContent={
            <div className="flex gap-2">
            <Button size="sm" variant="flat" color="success" startContent={<IconPlus size={16} />} onPress={() => setCreating({})}>
              <span>Nuevo<span className="max-sm:hidden"> producto</span></span>
            </Button>
            <Button
              size="sm"
              variant="flat"
              aria-label="Actualizar"
              className="max-sm:min-w-0 max-sm:gap-0 max-sm:px-2.5"
              onPress={() => {
                own.refresh();
                theirs.refresh();
              }}
              isLoading={isLoading}
              startContent={!isLoading && <IconRefresh size={16} />}
            >
              <span className="max-sm:hidden">Actualizar</span>
            </Button>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-2 sm:flex">
          <SearchBox onSearch={(v) => pick(() => setSearch(v))} />
          <Select
            aria-label="Categoría"
            popoverProps={{ classNames: { content: "max-sm:min-w-60" } }}
            placeholder="Categorías"
            className="sm:max-w-56"
            selectedKeys={category ? [category] : []}
            onSelectionChange={(keys) => pick(() => setCategory(String(Array.from(keys)[0] ?? "")))}
            items={categories}
          >
            {(c) => <SelectItem key={c.key}>{c.label}</SelectItem>}
          </Select>
          <Select
            aria-label="Tienda"
            className="sm:max-w-44"
            selectedKeys={[store]}
            disallowEmptySelection
            onSelectionChange={(keys) => pick(() => setStore(String(Array.from(keys)[0]) as BusinessBranch | "both"))}
            items={[{ key: "both", label: "Ambas tiendas" }, ...[branch, other].map((b) => ({ key: b as string, label: `Solo ${BUSINESS_BRANCH_MAP[b].title}` }))]}
          >
            {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
          </Select>
          <Select
            aria-label="Existencia"
            className="sm:max-w-44"
            selectedKeys={[stockKey]}
            disallowEmptySelection
            onSelectionChange={(keys) => pick(() => setStockKey(String(Array.from(keys)[0])))}
            items={STOCK_FILTERS}
          >
            {(f) => <SelectItem key={f.key}>{f.label}</SelectItem>}
          </Select>
        </div>

        <OrderBar />
        <CountBar branch={branch} />

        {[own, theirs].map(
          (inv, i) =>
            inv.error && (
              <p key={i} role="alert" className="text-sm text-danger">
                {BUSINESS_BRANCH_MAP[i ? other : branch].title}: {inv.error}.{inv.snapshot ? " Se muestran los últimos datos cargados." : ""}
              </p>
            ),
        )}
        {own.snapshot && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-soft-light">
              {numberFormatter.format(filtered.length)} de {numberFormatter.format(all.length)} productos · datos de las{" "}
              {new Date(own.snapshot.at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}
              {!otherProducts && theirs.isLoading && ` · cargando ${BUSINESS_BRANCH_MAP[other].title}…`}
            </p>
            {/* Only with a search or filter on: ordering the whole catalog by accident is never the intent. */}
            {filtered.length > 0 && filtered.length < all.length && (
              <div className="flex flex-wrap gap-2">
                <CountAddAll
                  groups={[
                    { branch, pairing, search, products: mine },
                    { branch: other, pairing: otherPairing, search, products: onlyThere },
                  ]}
                />
                {mine.length > 0 && (
                  <Button size="sm" variant="flat" color="primary" onPress={() => setBulk(branch)}>
                    Pedir estos {numberFormatter.format(mine.length)} productos
                  </Button>
                )}
                {onlyThere.length > 0 && (
                  <Button size="sm" variant="flat" color="primary" onPress={() => setBulk(other)}>
                    {store === other
                      ? `Pedir estos ${numberFormatter.format(onlyThere.length)} productos`
                      : `Pedir ${numberFormatter.format(onlyThere.length)} de solo ${BUSINESS_BRANCH_MAP[other].title}`}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {/* isolate: HeroUI paints stripes at z -10, which would fall behind the card. */}
        <div key={currentPage} className="isolate flex-1 min-h-0 overflow-auto">
          {/* Phones: the columns don't fit, so each product is a stacked row. */}
          {!wide && (
            <ul className="sm:hidden" aria-label="Inventario de las tiendas">
              {rows.map((r) => (
                <li key={r.id} className="flex gap-3 rounded-lg px-2 py-2.5 even:bg-light/5">
                  <div className="flex-1 min-w-0">
                    {nameButton(r)}
                    <p className="text-xs text-soft-light">
                      {r.p.code} · <span className="text-light">$ <Price here={store === "both" ? r.here : r.p} there={store === "both" ? r.there : null} /></span>
                    </p>
                    <p className="text-sm">
                      {BUSINESS_BRANCH_MAP[branch].title}: <Stock product={r.here} loading={!products} /> · {BUSINESS_BRANCH_MAP[other].title}:{" "}
                      <Stock product={r.there} loading={!otherProducts} />
                    </p>
                    {r.p.entry_date && (
                      <p className="text-xs text-soft-light">
                        Entrada {formatDate(r.p.entry_date)} ({numberFormatter.format(r.p.entry_qty!)})
                      </p>
                    )}
                    {r.p.supplier && (
                      <p className="text-xs text-soft-light break-words">
                        {r.p.supplier} ({formatDate(r.p.supplier_date!)})
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">{actions(r)}</div>
                </li>
              ))}
            </ul>
          )}
          {!wide && !rows.length && (
            <div className="sm:hidden flex justify-center py-10 text-sm text-soft-light">
              {isLoading ? <Spinner label="Consultando las tiendas..." /> : "Sin productos"}
            </div>
          )}

          {wide && (
            <Table
              className="max-sm:hidden"
              aria-label="Inventario de las tiendas"
              removeWrapper
              isHeaderSticky
              isStriped
              classNames={{ td: "group-hover/tr:bg-primary/15 first:rounded-l-lg last:rounded-r-lg" }}
            >
              <TableHeader>
                <TableColumn>Código</TableColumn>
                <TableColumn>Producto</TableColumn>
                <TableColumn align="end">{BUSINESS_BRANCH_MAP[branch].title}</TableColumn>
                <TableColumn align="end">{BUSINESS_BRANCH_MAP[other].title}</TableColumn>
                <TableColumn align="end">Precio (COP)</TableColumn>
                <TableColumn>Última entrada</TableColumn>
                <TableColumn>Último proveedor</TableColumn>
                <TableColumn align="end">Pedir</TableColumn>
              </TableHeader>
              <TableBody
                items={rows}
                isLoading={isLoading && !own.snapshot}
                loadingContent={<Spinner label="Consultando las tiendas..." />}
                emptyContent={isLoading ? " " : "Sin productos"}
              >
                {(r) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.p.code}</TableCell>
                    <TableCell>{nameButton(r)}</TableCell>
                    <TableCell className="text-right">
                      <Stock product={r.here} loading={!products} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Stock product={r.there} loading={!otherProducts} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Price here={store === "both" ? r.here : r.p} there={store === "both" ? r.there : null} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {r.p.entry_date ? `${formatDate(r.p.entry_date)} (${numberFormatter.format(r.p.entry_qty!)})` : "--"}
                    </TableCell>
                    <TableCell>{r.p.supplier ? `${r.p.supplier} (${formatDate(r.p.supplier_date!)})` : "--"}</TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">{actions(r)}</div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </div>

        {relating && (
          <LinkSheet
            name={relating.product.name}
            detail={`${relating.product.code} · venta $${numberFormatter.format(relating.product.price)}`}
            price={relating.product.price}
            branch={relating.branch === branch ? other : branch}
            products={(relating.branch === branch ? otherProducts : products) ?? []}
            current={null}
            onPick={(to) => relate(relating.branch, relating.product.code, to)}
            onRemove={() => setRelating(null)}
            onClose={() => setRelating(null)}
            onCreate={() => {
              const { branch: at, product } = relating;
              setCreating({ from: { branch: at, product, notSold: !!links && linkedTo(links, at, product.code, at === branch ? other : branch) === null } });
              setRelating(null);
            }}
          />
        )}

        {creating && (
          <NewProduct
            from={creating.from}
            name={creating.from ? undefined : search}
            onClose={() => setCreating(null)}
          />
        )}

        {naming && (
          <AliasSheet
            branch={naming.branch}
            aliasKey={naming.product.code}
            title={naming.product.name}
            onClose={() => setNaming(null)}
            onSaved={() => (naming.branch === branch ? own : theirs).refresh()}
          />
        )}
        <ProductStats
          onChanged={(now, at) => {
            setStatsFor((v) => v && v.sides[at] ? { ...v, product: v.branch === at ? { ...v.product, ...now } : v.product, sides: { ...v.sides, [at]: { ...v.sides[at]!, ...now } } } : v);
          }}
          branch={statsFor?.branch ?? branch}
          product={statsFor?.product ?? null}
          twin={(() => {
            const there = statsFor && (statsFor.branch === branch ? other : branch);
            const t = there && statsFor!.sides[there];
            return t ? { store: BUSINESS_BRANCH_MAP[there].title, code: t.code, name: t.name, branch: there, price: t.price } : null;
          })()}
          stores={statsFor?.sides[branch] && statsFor.sides[other] ? { options: [branch, other], onChange: (b) => setStatsFor((v) => v && { ...v, branch: b, product: v.sides[b]! }) } : undefined}
          onClose={() => setStatsFor(null)}
        />
        <BulkOrder
          isOpen={bulk !== null}
          onClose={() => setBulk(null)}
          branch={bulk ?? branch}
          items={bulk === other ? onlyThere : mine}
          pairing={bulk === other ? otherPairing : pairing}
        />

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
