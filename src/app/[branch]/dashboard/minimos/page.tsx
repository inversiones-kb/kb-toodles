"use client";

import CardTitle from "@/components/home/CardTitle";
import BulkOrder from "@/components/orders/BulkOrder";
import OrderBar from "@/components/orders/OrderBar";
import SearchBox from "@/components/orders/SearchBox";
import QtyInput from "@/components/orders/QtyInput";
import { STOCK_RULES } from "@/data/stockRules";
import useInventory from "@/hooks/useInventory";
import useIsWide from "@/hooks/useIsWide";
import usePairing from "@/hooks/usePairing";
import useSales from "@/hooks/useSales";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import { categoryLabel, filterInventory } from "@/utils/inventory.utils";
import { belowMinimum } from "@/utils/stock-minimums";
import { Button, Pagination, Spinner } from "@heroui/react";
import { IconAlertTriangle, IconCopy, IconRefresh } from "@tabler/icons-react";
import clsx from "clsx";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const PAGE_SIZE = 50;
const MONTHS = 6;
const MIN_SALES = 3; // sale lines in those months that make a product worth restocking
const formatStock = (n: number) => moneyFormatter.format(n).replace(/,00$/, "");
const formatDate = (iso: string) => iso.split("-").reverse().join("/");

const chip = (on: boolean) =>
  clsx(
    "cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors",
    on ? "border-primary bg-primary/20 text-light" : "border-light/10 bg-light/5 text-soft-light hover:bg-light/10",
  );

// Groups sit under their department: smaller, squarer, indented behind a label.
const groupChip = (on: boolean) =>
  clsx(
    "cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors",
    on ? "border-secondary bg-secondary/20 text-light" : "border-transparent bg-light/5 text-soft-light hover:bg-light/10",
  );

/** Manual report: what is below its minimum, from products a reception note brought in recently. */
export default function MinimumsPage() {
  const branch = useParams().branch as BusinessBranch;
  const rules = STOCK_RULES[branch];
  const { snapshot, isLoading, error, refresh } = useInventory(branch);
  const pairing = usePairing(branch, snapshot?.products);
  const { sales, error: salesError } = useSales(branch);
  const wide = useIsWide();

  const [dep, setDep] = useState("");
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const [onlyOut, setOnlyOut] = useState(false);
  const [inactive, setInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [bulkOpen, setBulkOpen] = useState(false);

  const all = useMemo(
    () => (rules && snapshot ? belowMinimum(snapshot.products, rules, { months: MONTHS, includeInactive: inactive, sales, minSales: MIN_SALES }) : []),
    [snapshot, rules, inactive, sales],
  );
  const base = useMemo(() => (onlyOut ? all.filter((r) => r.product.stock <= 0) : all), [all, onlyOut]);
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
    if (!search.trim()) return scoped;
    const hits = new Set(filterInventory(scoped.map((r) => r.product), { search, category: "", maxStock: null }));
    return scoped.filter((r) => hits.has(r.product));
  }, [base, dep, group, search]);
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
      const head = `${categoryLabel(branch, r.rule.department)} · ${r.rule.label} (mínimo ${r.min})`;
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
            <SearchBox onSearch={(v) => pick(() => setSearch(v))} />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-24 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-soft-light">Departamento</span>
              <button type="button" className={chip(!dep)} onClick={() => pick(() => { setDep(""); setGroup(""); })}>
                Todos {numberFormatter.format(base.length)}
              </button>
              {depCounts.map(([d, n]) => (
                <button key={d} type="button" className={chip(dep === d)} onClick={() => pick(() => { setDep(d); setGroup(""); })}>
                  {categoryLabel(branch, d).slice(5)} {numberFormatter.format(n)}
                </button>
              ))}
            </div>
            {groupCounts.length > 0 && (
              <div className="ml-6 flex flex-wrap items-center gap-1.5 border-l-2 border-secondary/50 pl-3">
                <span className="w-14 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-soft-light">Grupo</span>
                <button type="button" className={groupChip(!group)} onClick={() => pick(() => setGroup(""))}>
                  Todos los grupos
                </button>
                {groupCounts.map(([g, n]) => (
                  <button key={g} type="button" className={groupChip(group === g)} onClick={() => pick(() => setGroup(g))}>
                    {g} {numberFormatter.format(n)}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4 text-xs text-soft-light">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" className="cursor-pointer" checked={onlyOut} onChange={(e) => pick(() => setOnlyOut(e.target.checked))} />
                  Solo agotados
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" className="cursor-pointer" checked={inactive} onChange={(e) => pick(() => setInactive(e.target.checked))} />
                  Incluir sin entrada ni ventas en {MONTHS} meses
                </label>
                <span>
                  {numberFormatter.format(filtered.length)} productos · datos de las{" "}
                  {new Date(snapshot.at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              {filtered.length > 0 && (
                <Button size="sm" variant="flat" color="primary" onPress={() => setBulkOpen(true)}>
                  Pedir estos {numberFormatter.format(filtered.length)} productos
                </Button>
              )}
            </div>
          </>
        )}

        <div key={`${currentPage}-${dep}-${group}`} className="isolate min-h-0 flex-1 overflow-auto">
          {!snapshot && <div className="flex justify-center py-10">{isLoading && <Spinner label="Consultando la sucursal..." />}</div>}
          {snapshot && !rows.length && <p className="py-10 text-center text-sm text-soft-light">Nada por debajo del mínimo con estos filtros.</p>}

          {!wide && (
            <ul aria-label="Productos bajo el mínimo">
              {rows.map(({ product: p, min, rule }) => {
                const twin = pairing.twinFor(p);
                return (
                  <li key={p.code} className="flex gap-3 rounded-lg px-2 py-2.5 even:bg-light/5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm">{p.name}</p>
                      <p className="text-xs text-soft-light">
                        {p.code} · {rule.label}
                      </p>
                      <p className="text-xs text-soft-light">
                        {p.entry_date ? `Entrada ${formatDate(p.entry_date)} (${numberFormatter.format(p.entry_qty!)})` : "Sin entradas"}
                        {sales && ` · ${sales[p.code] ?? 0} ventas`}
                        {twin && ` · ${BUSINESS_BRANCH_MAP[pairing.other].title}: ${formatStock(twin.stock)}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="text-right">
                        <p className={clsx("text-lg leading-tight", p.stock <= 0 ? "font-semibold text-danger" : "text-warning")}>
                          {formatStock(p.stock)}
                        </p>
                        <p className="text-[10px] text-soft-light">de {min}</p>
                      </div>
                      <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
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
                  <th className="px-2 py-2 text-right font-normal">Faltan</th>
                  <th className="px-2 py-2 font-normal">Última entrada</th>
                  <th className="px-2 py-2 text-right font-normal">Ventas {MONTHS}m</th>
                  <th className="px-2 py-2 text-right font-normal">{BUSINESS_BRANCH_MAP[pairing.other].title}</th>
                  <th className="px-2 py-2 text-right font-normal">Pedir</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ product: p, min, rule, missing }) => {
                  const twin = pairing.twinFor(p);
                  return (
                    <tr key={p.code} className="even:bg-light/5 hover:bg-primary/15">
                      <td className="rounded-l-lg px-2 py-2">
                        <p>{p.name}</p>
                        <p className="text-xs text-soft-light">
                          {p.code} · {rule.label}
                        </p>
                      </td>
                      <td className={clsx("px-2 py-2 text-right", p.stock <= 0 ? "font-semibold text-danger" : "text-warning")}>{formatStock(p.stock)}</td>
                      <td className="px-2 py-2 text-right">{min}</td>
                      <td className="px-2 py-2 text-right">{formatStock(missing)}</td>
                      <td className="whitespace-nowrap px-2 py-2">
                        {p.entry_date ? `${formatDate(p.entry_date)} (${numberFormatter.format(p.entry_qty!)})` : "--"}
                      </td>
                      <td className="px-2 py-2 text-right">{sales?.[p.code] ?? (sales ? 0 : "--")}</td>
                      <td className="px-2 py-2 text-right">{twin ? formatStock(twin.stock) : "--"}</td>
                      <td className="rounded-r-lg px-2 py-2 text-right">
                        <QtyInput branch={branch} code={p.code} name={p.name} price={p.price} stock={p.stock} pairing={pairing} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <BulkOrder isOpen={bulkOpen} onClose={() => setBulkOpen(false)} branch={branch} items={filtered.map((r) => r.product)} pairing={pairing} />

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
