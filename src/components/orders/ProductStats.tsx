"use client";

import { authFetch } from "@/lib/auth-fetch";
import type { ProductStats as Stats } from "@/app/api/inventory/product/route";
import { BusinessBranch } from "@/types/businessBranch.types";
import { numberFormatter } from "@/utils/formatters";
import useSales from "@/hooks/useSales";
import { salesMinimum, weeklyPace } from "@/utils/stock-minimums";
import { Modal, ModalBody, ModalContent, ModalHeader, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";

const num = (n: number) => numberFormatter.format(Math.round(n * 10) / 10);
const date = (iso: string) => iso.split("-").reverse().join("/");
const MONTH_NAMES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** The last 12 calendar months ending now, oldest first, as "YYYY-MM". */
function lastMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
}

export type StatsTarget = { code: string; name: string; stock: number; price: number };

/** One product's sales (by month), pace, how long its stock lasts, and its latest entries. */
export default function ProductStats({
  branch, product, twin, season = 1, onClose,
}: {
  branch: BusinessBranch; product: StatsTarget | null;
  /** The same product in the other store, shown under the name. */
  twin?: { store: string; code: string; name: string } | null;
  /** The group's season factor (see seasonIndexes), when the page has it. */
  season?: number; onClose: () => void;
}) {
  const [state, setState] = useState<{ code: string; stats?: Stats; error?: string } | null>(null);
  const code = product?.code;

  useEffect(() => {
    if (!code) return;
    let live = true;
    authFetch(`/api/inventory/product?branch=${branch}&code=${code}`)
      .then((r) => r.json())
      .then((d) => live && setState(d.success ? { code, stats: d.stats } : { code, error: d.message ?? "No se pudo cargar" }))
      .catch(() => live && setState({ code, error: "Error de red" }));
    return () => {
      live = false;
    };
  }, [branch, code]);

  const mine = state && state.code === code ? state : null;
  const stats = mine?.stats;
  const error = mine?.error;
  // The pace and minimum use the same figures as the minimums list (our history, closed weeks left out);
  // ADN's live numbers only fill in while that loads or for a product with no sales there.
  const { sales } = useSales(branch);
  const info = code ? sales?.[code] : undefined;
  const units = info?.u ?? stats?.units6 ?? 0;
  const idle = info ? (info.o ?? 0) : (stats?.out_days ?? 0);
  const pace = stats ? weeklyPace(units, 6, idle) : 0;
  const byMonth = new Map(stats?.months.map((m) => [m.month, m]));
  const months = lastMonths().map((m) => ({ m, units: byMonth.get(m)?.units ?? 0 }));
  const top = Math.max(1, ...months.map((x) => x.units));
  const total12 = months.reduce((a, x) => a + x.units, 0);

  return (
    <Modal isOpen={!!product} onClose={onClose} size="2xl" scrollBehavior="inside" classNames={{ base: "max-sm:m-2" }}>
      <ModalContent>
        <ModalHeader className="flex flex-col gap-0.5">
          <span className="text-base">{product?.name}</span>
          <span className="text-xs font-normal text-soft-light">{product?.code}</span>
          {twin && (
            <span className="mt-1 text-xs font-normal text-soft-light">
              {twin.store}: <span className="text-light">{twin.name}</span> · {twin.code}
            </span>
          )}
        </ModalHeader>
        <ModalBody className="gap-4 pb-6">
          {!stats && !error && <Spinner label="Consultando la sucursal..." className="py-8" />}
          {error && <p className="text-sm text-danger">{error}</p>}
          {stats && product && (
            <>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-soft-light">Existencia</dt><dd className="text-lg">{num(product.stock)}</dd></div>
                <div><dt className="text-xs text-soft-light" title="Solo cuenta las semanas con existencia">Vende por semana</dt><dd className="text-lg">{stats.lines6 ? num(pace) : "--"}</dd></div>
                <div>
                  <dt className="text-xs text-soft-light">Le alcanza para</dt>
                  <dd className="text-lg">{pace > 0 ? (product.stock <= 0 ? "agotado" : `${num(product.stock / pace)} sem`) : "--"}</dd>
                </div>
                <div><dt className="text-xs text-soft-light">Última venta</dt><dd className="text-lg">{stats.last_sale ? date(stats.last_sale) : "nunca"}</dd></div>
              </dl>
              {stats.lines6 >= 3 && (
                <p className="text-xs text-soft-light">
                  Con 3 semanas de cobertura, el mínimo por ventas sería {salesMinimum(units, 6, idle, undefined, season)}.
                  {Math.abs(season - 1) >= 0.1 && ` Temporada: sus semanas próximas suelen vender ×${season.toFixed(1).replace(".", ",")} lo normal.`}
                  {idle > 0 && ` En 6 meses hubo ${Math.round(idle)} días agotado o con la tienda cerrada; no cuentan para el ritmo.`}
                </p>
              )}

              <div>
                <p className="mb-2 text-xs text-soft-light">Unidades vendidas por mes · {num(total12)} en 12 meses</p>
                <div className="flex h-28 items-end gap-1.5" role="img" aria-label="Ventas por mes">
                  {months.map(({ m, units }) => (
                    <div key={m} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                      <span className="text-[10px] text-soft-light">{units ? num(units) : ""}</span>
                      <div className="w-full rounded-t bg-primary/70" style={{ height: `${(units / top) * 100}%`, minHeight: units ? 2 : 0 }} />
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex gap-1.5">
                  {months.map(({ m }) => (
                    <span key={m} className="min-w-0 flex-1 text-center text-[10px] text-soft-light">{MONTH_NAMES[Number(m.slice(5)) - 1]}</span>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1 text-xs text-soft-light">Últimas entradas</p>
                {stats.entries.length === 0 && <p className="text-sm text-soft-light">Sin notas de recepción.</p>}
                <ul className="text-sm">
                  {stats.entries.map((e, i) => (
                    <li key={i} className="flex justify-between gap-3 py-0.5 even:bg-light/5">
                      <span>{date(e.date)}</span>
                      <span className="truncate text-soft-light">{e.supplier && e.supplier.toUpperCase() !== "INDEFINIDO" ? e.supplier : ""}</span>
                      <span>{num(e.qty)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
