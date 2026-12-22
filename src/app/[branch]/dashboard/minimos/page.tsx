"use client";

import CardTitle from "@/components/home/CardTitle";
import BulkOrder from "@/components/orders/BulkOrder";
import CountBar from "@/components/orders/CountBar";
import CountToggle, { CountAddAll } from "@/components/orders/CountToggle";
import OrderBar from "@/components/orders/OrderBar";
import SearchBox from "@/components/orders/SearchBox";
import OverrideButton from "@/components/orders/OverrideButton";
import ProductStats, { StatsTarget } from "@/components/orders/ProductStats";
import QtyInput from "@/components/orders/QtyInput";
import type { InTransit } from "@/app/api/orders/in-transit/route";
import { STOCK_RULES } from "@/data/stockRules";
import useInventory from "@/hooks/useInventory";
import useOverrides from "@/hooks/useOverrides";
import useInTransit from "@/hooks/useInTransit";
import useIsWide from "@/hooks/useIsWide";
import usePairing from "@/hooks/usePairing";
import useSales from "@/hooks/useSales";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import { categoryName, filterInventory } from "@/utils/inventory.utils";
import { belowMinimum, COVER_WEEKS, ORDER_WEEKS, seasonIndexes, weeklyPace } from "@/utils/stock-minimums";
import { Button, Checkbox, Pagination, Select, SelectItem, Spinner } from "@heroui/react";
import { IconAlertTriangle, IconCopy, IconRefresh } from "@tabler/icons-react";
import clsx from "clsx";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const PAGE_SIZE = 50;
const MONTHS = 6;
const SALES_STEPS = [1, 3, 6, 12, 24]; // sale lines in those months that make a product worth restocking
const ORDER_WEEKS_STEPS = [4, 6, 8, 12];
const SORTS = { code: "Código", sales: "Más vendidos", stock: "Menor existencia" } as const;
type Sort = keyof typeof SORTS;
const formatStock = (n: number) => moneyFormatter.format(n).replace(/,00$/, "");
const formatPace = (n: number) => (n >= 10 ? Math.round(n) : n.toFixed(1).replace(".", ","));
const formatDate = (iso: string) => iso.split("-").reverse().join("/");

/** What sent orders still have on the way for a product, under its stock. */
function OnWay({ t }: { t?: InTransit }) {
  if (!t) return null;
  const refs = t.orders.map((o) => (o.ref ? `#${o.ref}` : o.supplier || "pedido")).join(", ");
  return (
    <span className="block text-[10px] font-normal text-success" title={`En: ${refs}`}>
      {[t.way > 0 && `+${formatStock(t.way)} en camino`, t.deposit > 0 && `+${formatStock(t.deposit)} en depósito`, t.loaded > 0 && `${formatStock(t.loaded)} del stock aún en camino`, !t.way && !t.deposit && !t.loaded && t.unknown && "pedido"]
        .filter(Boolean)
        .join(" · ")}
    </span>
  );
}

/** Manual report: what is below its minimum, from products a reception note brought in recently. */
export default function MinimumsPage() {
  const branch = useParams().branch as BusinessBranch;
  const rules = STOCK_RULES[branch];
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const pairing = usePairing(branch, snapshot?.products);
  const { sales, at: salesAt, error: salesError } = useSales(branch);
  const { overrides, save, remove } = useOverrides(branch);
  const onWay = useInTransit(branch);
  const pace = (code: string) => formatPace(weeklyPace(sales?.[code]?.u ?? 0, MONTHS, sales?.[code]?.o ?? 0));
  const wide = useIsWide();

  const [dep, setDep] = useState("");
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("code");
  const [minSales, setMinSales] = useState(3);
  const [onlyOut, setOnlyOut] = useState(false);
  const [inactive, setInactive] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const [showOrdered, setShowOrdered] = useState(false);
  const [bySales, setBySales] = useState(true);
  const [seasonal, setSeasonal] = useState(true);
  const [orderWeeks, setOrderWeeks] = useState(ORDER_WEEKS);
  const [page, setPage] = useState(1);
  const [statsFor, setStatsFor] = useState<StatsTarget | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  const all = useMemo(
    () => (rules && snapshot ? belowMinimum(snapshot.products, rules, { months: MONTHS, includeInactive: inactive, sales, minSales, bySales, seasonal, orderWeeks, overrides, showExcluded }) : []),
    [snapshot, rules, inactive, sales, minSales, bySales, seasonal, orderWeeks, overrides, showExcluded],
  );
  // What sent orders still have on the way counts as stock: a product whose pending order covers its
  // minimum is not shown again (unless asked), so it is not ordered twice.
  const covered = (r: (typeof all)[number]) => {
    const t = onWay?.[r.product.code];
    return !!t && (t.unknown || r.product.stock + t.way + t.deposit >= r.min);
  };
  const orderedCount = useMemo(() => all.filter(covered).length, [all, onWay]);
  const base = useMemo(
    () => all.filter((r) => (!onlyOut || r.product.stock <= 0) && (showOrdered || !covered(r))),
    [all, onlyOut, showOrdered, onWay],
  );
  const depCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of base) m.set(r.rule.department, (m.get(r.rule.department) ?? 0) + 1);
    return [...m.entries()].sort();
  }, [base]);
  const groupCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of base) if (r.rule.department === dep) m.set(r.rule.label, (m.get(r.rule.label) ?? 0) + 1);
    // A department with a single rule has nothing to split.
    return m.size > 1 ? [...m.entries()] : [];
  }, [base, dep]);
  const filtered = useMemo(() => {
    const scoped = base.filter((r) => (!dep || r.rule.department === dep) && (!group || r.rule.label === group));
    const hits = search.trim() ? new Set(filterInventory(scoped.map((r) => r.product), { search, category: "", maxStock: null })) : null;
    const found = hits ? scoped.filter((r) => hits.has(r.product)) : scoped;
    // The base order (department, group, code) is already what "code" shows.
    if (sort === "sales") return [...found].sort((a, b) => (sales?.[b.product.code]?.u ?? 0) - (sales?.[a.product.code]?.u ?? 0));
    if (sort === "stock") return [...found].sort((a, b) => a.product.stock - b.product.stock);
    return found;
  }, [base, dep, group, search, sort, sales]);
  // Units missing to reach the desired stock, for the bulk order.
  const suggest = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of filtered) {
      const t = onWay?.[r.product.code];
      const need = Math.ceil(r.desired - r.product.stock - (t ? t.way + t.deposit : 0));
      if (need > 0 && !t?.unknown) m[r.product.code] = need;
    }
    return m;
  }, [filtered, onWay]);
  const statsSeason = useMemo(() => {
    if (!statsFor || !rules || !seasonal) return 1;
    const { index, keyOf } = seasonIndexes(snapshot?.products ?? [], sales, rules);
    return index.get(keyOf(statsFor)) ?? 1;
  }, [statsFor, rules, seasonal, snapshot, sales]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const pick = (fn: () => void) => {
    fn();
    setPage(1);
  };

  const copyList = async () => {
    const lines = [`EXISTENCIAS BAJO EL MÍNIMO - ${BUSINESS_BRANCH_MAP[branch].title} - ${new Date().toLocaleDateString("es-VE")}`];
    let last = "";
    for (const r of filtered) {
      const head = `${categoryName(branch, r.rule.department)} · ${r.rule.label} (mínimo ${r.min})`;
      if (head !== last) lines.push("", head);
      last = head;
      lines.push(`- ${r.product.code} ${r.product.name}: ${formatStock(r.product.stock)} de ${r.min}`);
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    toast.success(`Lista de ${numberFormatter.format(filtered.length)} productos copiada`);
  };

  if (!rules) {
    return (
      <main className="h-full">
        <section className="h-full rounded-3xl bg-layer-2 p-3">
          <CardTitle Icon={IconAlertTriangle} title="Existencias mínimas" />
          <p className="p-4 text-sm text-soft-light">Esta sucursal todavía no tiene mínimos definidos.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="flex h-full gap-5">
      <section className="flex h-full min-h-0 w-full flex-col gap-3 rounded-3xl bg-layer-2 p-3">
        <CardTitle
          Icon={IconAlertTriangle}
          title="Existencias mínimas"
          endContent={
            <div className="flex gap-2">
              <Button size="sm" variant="flat" onPress={copyList} isDisabled={!filtered.length} startContent={<IconCopy size={16} />}>
                Copiar lista
              </Button>
              <Button size="sm" variant="flat" onPress={refresh} isLoading={isLoading} startContent={!isLoading && <IconRefresh size={16} />}>
                Actualizar
              </Button>
            </div>
          }
        />

        <OrderBar />
        <CountBar branch={branch} />

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}.{snapshot ? " Se muestran los últimos datos cargados." : ""}
          </p>
        )}

        {salesError && (
          <p role="alert" className="text-sm text-warning">
            {salesError}: sin las ventas, solo se cuentan productos con entrada reciente.
          </p>
        )}

        {snapshot && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-48 flex-1">
                <SearchBox onSearch={(v) => pick(() => setSearch(v))} />
              </div>
              <Select
                aria-label="Departamento"
                placeholder="Todos los departamentos"
                size="sm"
                className="w-full sm:w-64"
                selectedKeys={dep ? [dep] : []}
                onSelectionChange={(keys) => pick(() => { setDep(String(Array.from(keys)[0] ?? "")); setGroup(""); })}
                items={depCounts.map(([d, n]) => ({ key: d, label: `${categoryName(branch, d)} (${numberFormatter.format(n)})` }))}
              >
                {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
              </Select>
              {groupCounts.length > 0 && (
                <Select
                  aria-label="Grupo"
                  placeholder="Todos los grupos"
                  size="sm"
                  className="w-full sm:w-56"
                  selectedKeys={group ? [group] : []}
                  onSelectionChange={(keys) => pick(() => setGroup(String(Array.from(keys)[0] ?? "")))}
                  items={groupCounts.map(([g, n]) => ({ key: g, label: `${g} (${numberFormatter.format(n)})` }))}
                >
                  {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
                </Select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-soft-light">
              <Checkbox size="sm" isSelected={onlyOut} onValueChange={(v) => pick(() => setOnlyOut(v))}>
                Solo agotados
              </Checkbox>
              <Checkbox size="sm" isSelected={inactive} onValueChange={(v) => pick(() => setInactive(v))} title={`Sin entrada ni ventas suficientes en ${MONTHS} meses`}>
                Incluir inactivos
              </Checkbox>
              {orderedCount > 0 && (
                <Checkbox size="sm" isSelected={showOrdered} onValueChange={(v) => pick(() => setShowOrdered(v))} title="Productos que ya están en un pedido enviado y cuya llegada cubre el mínimo">
                  Ver ya pedidos ({orderedCount})
                </Checkbox>
              )}
              {Object.values(overrides).some((o) => o.exclude) && (
                <Checkbox size="sm" isSelected={showExcluded} onValueChange={(v) => pick(() => setShowExcluded(v))}>
                  Ver excluidos ({Object.values(overrides).filter((o) => o.exclude).length})
                </Checkbox>
              )}
              <Checkbox size="sm" isSelected={bySales} onValueChange={(v) => pick(() => setBySales(v))} title={`Mínimo = ${COVER_WEEKS} semanas de lo que vende el producto (si tiene ventas suficientes); si no, el de la regla`}>
                Mínimo por ventas
              </Checkbox>
              <Checkbox size="sm" isSelected={seasonal} onValueChange={(v) => pick(() => setSeasonal(v))} title="Ajusta el ritmo según cómo vendió el grupo en las mismas semanas del año pasado (inicio de clases, Navidad...)">
                Ajustar por temporada
              </Checkbox>
              <Select
                aria-label="Semanas a cubrir al pedir"
                size="sm"
                className="w-56"
                startContent={<span className="whitespace-nowrap text-xs text-soft-light">Pedir para:</span>}
                selectedKeys={[String(orderWeeks)]}
                disallowEmptySelection
                onSelectionChange={(keys) => pick(() => setOrderWeeks(Number(Array.from(keys)[0])))}
                items={ORDER_WEEKS_STEPS.map((n) => ({ key: String(n), label: `${n} semanas` }))}
              >
                {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
              </Select>
              <Select
                aria-label="Ordenar"
                size="sm"
                className="w-40"
                startContent={<span className="text-xs text-soft-light">Orden:</span>}
                selectedKeys={[sort]}
                disallowEmptySelection
                onSelectionChange={(keys) => pick(() => setSort(String(Array.from(keys)[0]) as Sort))}
                items={Object.entries(SORTS).map(([key, label]) => ({ key, label }))}
              >
                {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
              </Select>
              <Select
                aria-label="Activo si vendió"
                size="sm"
                className="w-52"
                startContent={<span className="whitespace-nowrap text-xs text-soft-light">Activo si vendió:</span>}
                selectedKeys={[String(minSales)]}
                disallowEmptySelection
                onSelectionChange={(keys) => pick(() => setMinSales(Number(Array.from(keys)[0])))}
                items={SALES_STEPS.map((n) => ({ key: String(n), label: `${n}+` }))}
              >
                {(o) => <SelectItem key={o.key}>{o.label}</SelectItem>}
              </Select>
              <span className="ml-auto max-lg:hidden">
                {numberFormatter.format(filtered.length)} productos · existencias {new Date(snapshot.at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}{salesAt ? ` · ventas de ${new Date(salesAt).toLocaleString("es-VE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
              </span>
              {filtered.length > 0 && (
                <>
                  <CountAddAll groups={[{ branch, pairing, search, products: filtered.map((r) => r.product) }]} />
                  <Button size="sm" variant="flat" color="primary" onPress={() => setBulkOpen(true)}>
                    Pedir estos {numberFormatter.format(filtered.length)}
                  </Button>
                </>
              )}
            </div>
          </>
        )}

        <div key={`${currentPage}-${dep}-${group}`} className="isolate min-h-0 flex-1 overflow-auto">
          {!snapshot && <div className="flex justify-center py-10">{isLoading && <Spinner label="Consultando la sucursal..." />}</div>}
          {snapshot && !rows.length && <p className="py-10 text-center text-sm text-soft-light">Nada por debajo del mínimo con estos filtros.</p>}

          {!wide && (
            <ul aria-label="Productos bajo el mínimo">
              {rows.map(({ product: p, min, rule, source, ruleMin }) => {
                const twin = pairing.twinFor(p);
                return (
                  <li key={p.code} className="flex gap-3 rounded-lg px-2 py-2.5 even:bg-light/5">
                    <div className="min-w-0 flex-1">
                      <button type="button" className="cursor-pointer text-left text-sm break-words hover:underline" onClick={() => setStatsFor(p)}>{p.name}</button>
                      <p className="text-xs text-soft-light">
                        {p.code} · {rule.label}
                      </p>
                      <p className="text-xs text-soft-light">
                        {p.entry_date ? `Entrada ${formatDate(p.entry_date)} (${numberFormatter.format(p.entry_qty!)})` : "Sin entradas"}
                        {sales && ` · vende ${pace(p.code)}/sem`}
                        {twin && ` · ${BUSINESS_BRANCH_MAP[pairing.other].title}: ${formatStock(twin.stock)}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="text-right">
                        <p className={clsx("text-lg leading-tight", p.stock <= 0 ? "font-semibold text-danger" : "text-warning")}>
                          {formatStock(p.stock)}
                        </p>
                        <OnWay t={onWay?.[p.code]} />
                        <p className="text-[10px] text-soft-light">de {min}{source === "ventas" && ruleMin > 0 ? ` (regla ${ruleMin})` : ""}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <OverrideButton code={p.code} name={p.name} current={overrides[p.code]} onSave={save} onRemove={remove} />
                        <CountToggle branch={branch} product={p} pairing={pairing} search={search} />
                        <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {wide && rows.length > 0 && (
            <table className="w-full text-sm" aria-label="Productos bajo el mínimo">
              <thead className="sticky top-0 z-10 bg-layer-2 text-left text-xs text-soft-light">
                <tr>
                  <th className="px-2 py-2 font-normal">Producto</th>
                  <th className="px-2 py-2 text-right font-normal">Existencia</th>
                  <th className="px-2 py-2 text-right font-normal">Mínimo</th>
                  <th className="px-2 py-2 text-right font-normal" title={`Existencia a la que apuntar al pedir: ${orderWeeks} semanas de venta, con temporada`}>Deseado</th>
                  <th className="px-2 py-2 font-normal">Última entrada</th>
                  <th className="px-2 py-2 text-right font-normal">Vende/sem</th>
                  <th className="px-2 py-2 text-right font-normal">{BUSINESS_BRANCH_MAP[pairing.other].title}</th>
                  <th className="px-2 py-2 text-right font-normal">Pedir</th>
                  <th className="w-10 px-1 py-2" aria-label="Excepción" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ product: p, min, rule, desired, source, ruleMin }) => {
                  const twin = pairing.twinFor(p);
                  return (
                    <tr key={p.code} className="even:bg-light/5 hover:bg-primary/15">
                      <td className="rounded-l-lg px-2 py-2">
                        <button type="button" className="cursor-pointer text-left hover:underline" onClick={() => setStatsFor(p)}>
                          {p.name}
                        </button>
                        <p className="text-xs text-soft-light">
                          {p.code} · {rule.label}
                        </p>
                      </td>
                      <td className={clsx("px-2 py-2 text-right", p.stock <= 0 ? "font-semibold text-danger" : "text-warning")}>
                        {formatStock(p.stock)}
                        <OnWay t={onWay?.[p.code]} />
                      </td>
                      <td className="px-2 py-2 text-right" title={source === "regla" ? "Mínimo de la regla del grupo" : source === "ventas" ? `${COVER_WEEKS} semanas de venta${ruleMin > 0 ? ` (la regla dice ${ruleMin})` : ""}` : "Mínimo propio"}>
                        {min}
                        {source === "propio" && <span className="block text-[10px] text-soft-light">propio</span>}
                        {source === "ventas" && <span className="block text-[10px] text-soft-light">por ventas{ruleMin > 0 ? ` · regla ${ruleMin}` : ""}</span>}
                      </td>
                      <td className="px-2 py-2 text-right">{formatStock(desired)}</td>
                      <td className="whitespace-nowrap px-2 py-2">
                        {p.entry_date ? `${formatDate(p.entry_date)} (${numberFormatter.format(p.entry_qty!)})` : "--"}
                      </td>
                      <td className="px-2 py-2 text-right" title={`${sales?.[p.code]?.n ?? 0} ventas, ${sales?.[p.code]?.u ?? 0} unidades en ${MONTHS} meses, agotado ${sales?.[p.code]?.o ?? 0} días`}>{sales ? pace(p.code) : "--"}</td>
                      <td className="px-2 py-2 text-right">{twin ? formatStock(twin.stock) : "--"}</td>
                      <td className="px-2 py-2 text-right">
                        <CountToggle branch={branch} product={p} pairing={pairing} search={search} />
                        <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
                      </td>
                      <td className="rounded-r-lg px-1 py-2">
                        <OverrideButton code={p.code} name={p.name} current={overrides[p.code]} onSave={save} onRemove={remove} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <ProductStats branch={branch} product={statsFor} season={statsSeason} onClose={() => setStatsFor(null)} />
        <BulkOrder isOpen={bulkOpen} onClose={() => setBulkOpen(false)} branch={branch} items={filtered.map((r) => r.product)} pairing={pairing} suggest={suggest} />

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
