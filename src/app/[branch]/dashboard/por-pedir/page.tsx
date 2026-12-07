"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import { STOCK_RULES } from "@/data/stockRules";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import useInTransit from "@/hooks/useInTransit";
import useInventory from "@/hooks/useInventory";
import useOverrides from "@/hooks/useOverrides";
import useSales from "@/hooks/useSales";
import { authFetch } from "@/lib/auth-fetch";
import { useMemoryStore } from "@/store/memoryStore";
import { useOrderStore } from "@/store/orderStore";
import { BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { inOrderingSeason, upcomingEvent } from "@/utils/events";
import { cleanName } from "@/utils/orders.utils";
import { belowMinimum, ORDER_WEEKS, weeklyPace } from "@/utils/stock-minimums";
import { groupName, SNOOZE_DAYS, SuggestionGroup, suggestGroups } from "@/utils/suggestions";
import { categoryName, filterInventory, InventoryProduct } from "@/utils/inventory.utils";
import { Button, Checkbox, Chip, Input, Select, SelectItem, Spinner } from "@heroui/react";
import { IconChevronDown, IconListCheck } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type Product = { code: string; name: string; price: number; stock: number };
const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(n);

/** Codes she said "not now" to (shared between devices). Undefined while loading. */
function useSnoozed(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; codes: Set<string> } | null>(null);
  useEffect(() => {
    let live = true;
    authFetch(`/api/suggestions/snooze?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => live && setState({ branch, codes: new Set(d.success ? d.codes : []) }))
      .catch(() => live && setState({ branch, codes: new Set() }));
    return () => {
      live = false;
    };
  }, [branch]);

  const set = async (codes: string[], undo = false) => {
    const res = await authFetch("/api/suggestions/snooze", { method: "PUT", body: JSON.stringify({ branch, codes, undo }) });
    if (!res.ok) return toast.error("No se pudo guardar");
    setState((s) => {
      const next = new Set(s?.codes);
      for (const c of codes) {
        if (undo) next.delete(c);
        else next.add(c);
      }
      return { branch, codes: next };
    });
    if (!undo) toast.success(`No se sugerirá por ${SNOOZE_DAYS} días`, { action: { label: "Deshacer", onClick: () => set(codes, true) } });
  };
  return { snoozed: state?.branch === branch ? state.codes : undefined, set };
}

export default function ToOrderPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const rules = STOCK_RULES[branch];
  const { snapshot, error } = useInventory(branch);
  const { sales, error: salesError } = useSales(branch);
  const { overrides } = useOverrides(branch);
  const pending = useInTransit(branch);
  const [weeks, setWeeks] = useState(ORDER_WEEKS);
  const { snoozed, set: snooze } = useSnoozed(branch);
  const drafts = useOrderStore((s) => s.drafts);
  const memory = useMemoryStore((s) => s.byBranch[branch]);

  useEffect(() => {
    useOrderStore.getState().loadDrafts();
    useMemoryStore.getState().load();
  }, []);

  const groupOfProduct = useMemo(() => (p: InventoryProduct) => groupName(p, rules ?? [], (d) => categoryName(branch, d)), [rules, branch]);

  const result = useMemo(() => {
    if (!rules || !snapshot || !sales || pending === undefined || !snoozed) return null;
    const rows = belowMinimum(snapshot.products, rules, { sales, overrides, orderWeeks: weeks });
    const inDrafts = drafts.flatMap((d) => d.product_keys.filter((k) => k.startsWith(`${branch}:`)).map((k) => k.slice(branch.length + 1)));
    const today = caracasDay(new Date());
    return suggestGroups(rows.filter((r) => inOrderingSeason(groupOfProduct(r.product), today)), {
      sales,
      pending: pending ?? {},
      skip: new Set([...snoozed, ...inDrafts]),
      groupOf: (r) => groupOfProduct(r.product),
    });
  }, [rules, snapshot, sales, pending, snoozed, overrides, drafts, branch, weeks, groupOfProduct]);

  const failed = error || salesError;

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconListCheck}
          title="Por pedir"
          endContent={
            <>
              <Select
                aria-label="Pedir para cuántas semanas"
                size="sm"
                className="w-40"
                selectedKeys={[String(weeks)]}
                onSelectionChange={(keys) => setWeeks(Number([...keys][0] ?? ORDER_WEEKS))}
              >
                {[2, 4, 6, 8].map((w) => (
                  <SelectItem key={String(w)} textValue={`Para ${w} semanas`}>{`Para ${w} semanas`}</SelectItem>
                ))}
              </Select>
              <Button as={BranchLink} href="/dashboard/minimos" size="sm" variant="flat">
                Ver todos
              </Button>
            </>
          }
        />
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
          {failed && <p className="text-sm text-danger">{failed}</p>}
          {!failed && !result && <Spinner className="py-10" label="Revisando existencias y ventas…" />}
          {pending === null && <p className="text-xs text-warning">No se pudo revisar lo que ya está pedido: podría repetirse algo.</p>}
          {result && !result.groups.length && <p className="py-10 text-center text-sm text-soft-light">Nada urgente por pedir. 🎉</p>}
          {result?.groups.map((g, i) => (
            <GroupCard
              key={`${branch}:${weeks}:${g.key}`}
              branch={branch}
              group={g}
              memory={memory}
              startOpen={i === 0}
              onSnooze={snooze}
              allOfGroup={() => (snapshot?.products ?? []).filter((p) => groupOfProduct(p) === g.key)}
              paceOf={(code) => weeklyPace(sales?.[code]?.u ?? 0, 6, sales?.[code]?.o ?? 0)}
              comingOf={(code) => (pending?.[code] ? pending[code].way + pending[code].deposit : 0)}
            />
          ))}
          {result && (result.otherGroups > 0 || result.groups.length > 0) && (
            <p className="text-xs text-soft-light">
              Se muestran solo los grupos más importantes
              {result.otherGroups > 0 ? ` (hay ${result.otherGroups} más, que irán apareciendo al atender estos)` : ""}.
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

const PAGE = 40;
type Line = { product: InventoryProduct | Product; pace: number; season: number; need: number; suggested: boolean };

function GroupCard({
  branch,
  group,
  memory,
  startOpen,
  onSnooze,
  allOfGroup,
  paceOf,
  comingOf,
}: {
  branch: BusinessBranch;
  group: SuggestionGroup<Product>;
  memory: ReturnType<typeof useMemoryStore.getState>["byBranch"][BusinessBranch];
  startOpen: boolean;
  onSnooze: (codes: string[]) => void;
  allOfGroup: () => InventoryProduct[];
  paceOf: (code: string) => number;
  comingOf: (code: string) => number;
}) {
  const router = useBranchRouter();
  const [open, setOpen] = useState(startOpen);
  const event = upcomingEvent(group.key, caracasDay(new Date()));
  // What she changed: ticked or unticked, and typed quantities. Suggested lines start ticked.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [supplier, setSupplier] = useState("");
  const [busy, setBusy] = useState(false);
  const [whole, setWhole] = useState(false);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);

  const suggested: Line[] = group.items.map((s) => ({ ...s, suggested: true }));
  // The whole group, on request: the suggested ones, then the others that are low, then the rest by sales.
  const everything = useMemo<Line[] | null>(() => {
    if (!whole) return null;
    const known = new Map([...group.items, ...group.rest].map((s) => [s.product.code, s]));
    const others = allOfGroup()
      .filter((p) => !known.has(p.code))
      .map((p) => ({ product: p, pace: paceOf(p.code), season: 1, need: 0, suggested: false }))
      .sort((a, b) => b.pace - a.pace || a.product.code.localeCompare(b.product.code));
    return [...group.items.map((s) => ({ ...s, suggested: true })), ...group.rest.map((s) => ({ ...s, suggested: false })), ...others];
  }, [whole, group]);

  const lines = everything ?? suggested;
  const found = search.trim()
    ? (() => {
        const hits = new Set(filterInventory(lines.map((l) => l.product as InventoryProduct), { search, category: "", maxStock: null }).map((p) => p.code));
        return lines.filter((l) => hits.has(l.product.code));
      })()
    : lines;

  // How she ordered each product last time (unit and pieces); without memory, by the piece.
  const packing = (l: Line) => {
    const m = memory?.[l.product.code];
    const pieces = m?.pieces_per_unit ?? (m?.unit === "doc" ? 12 : undefined);
    const unit = m?.unit && pieces ? m.unit : "und";
    return { unit, qty: unit === "und" ? l.need : Math.ceil(l.need / pieces!) };
  };
  const textOf = (l: Line) => typed[l.product.code] ?? (packing(l).qty > 0 ? String(packing(l).qty) : "");
  const isOn = (l: Line) => picked[l.product.code] ?? l.suggested;
  const chosen = lines.filter((l) => isOn(l) && Number(textOf(l)) > 0);

  // Suppliers she used before for these products: a hint, never an obligation.
  const suppliers = [...new Set(group.items.flatMap((s) => memory?.[s.product.code]?.last?.supplier || []))].slice(0, 3);

  const createOrder = async () => {
    setBusy(true);
    try {
      const store = useOrderStore.getState();
      await store.startNew();
      if (supplier.trim()) store.patchOrder({ supplier: supplier.trim() });
      const byUnit = new Map<string, Line[]>();
      for (const l of chosen) byUnit.set(packing(l).unit, [...(byUnit.get(packing(l).unit) ?? []), l]);
      for (const [unit, items] of byUnit) {
        await store.setManyQtys(
          items.map((l) => [
            { p: { branch, code: l.product.code, name: l.product.name, group: categoryName(branch, l.product.code.slice(0, 2)) }, qty: Number(textOf(l)) },
          ]),
          unit,
          null,
        );
      }
      await store.flush();
      router.push(`/dashboard/pedidos/${useOrderStore.getState().order!.id}`);
    } catch {
      toast.error("No se pudo crear el pedido");
      setBusy(false);
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 rounded-2xl bg-layer-3 p-3">
      <button type="button" onClick={() => setOpen(!open)} className="flex cursor-pointer items-center gap-2 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{group.key}</p>
          <p className="truncate text-xs text-soft-light">
            {group.items.length} sugeridos{group.out ? ` · ${group.out} agotados` : ""}
            {group.rest.length ? ` · ${group.rest.length} más por pedir` : ""}
            {!open && ` · ${group.items.slice(0, 2).map((s) => cleanName(s.product.name)).join(", ")}…`}
          </p>
        </div>
        <IconChevronDown size={18} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      {open && (
        <>
          {event && <p className="text-xs text-warning">{event}</p>}
          {whole && (
            <Input
              size="sm"
              aria-label={`Buscar en ${group.key}`}
              placeholder={`Buscar en ${group.key}`}
              value={search}
              onValueChange={(v) => {
                setSearch(v);
                setShown(PAGE);
              }}
              isClearable
            />
          )}
          <ul className="flex flex-col">
            {found.slice(0, whole ? shown : found.length).map((l) => {
              const code = l.product.code;
              const coming = comingOf(code);
              return (
                <li key={code} className="flex items-center gap-2 border-t border-light/5">
                  {/* The whole text side is the checkbox's label: tapping anywhere on it ticks the line. */}
                  <Checkbox
                    size="sm"
                    isSelected={isOn(l)}
                    onValueChange={(on) => setPicked((p) => ({ ...p, [code]: on }))}
                    classNames={{ base: "m-0 max-w-full flex-1 items-center py-1.5", label: "min-w-0 flex-1" }}
                  >
                    <span className="block truncate text-sm">{cleanName(l.product.name)}</span>
                    <span className="block text-xs text-soft-light">
                      <span className={l.product.stock <= 0 ? "text-danger" : l.need > 0 ? "text-warning" : undefined}>
                        {l.product.stock <= 0 ? "Agotado" : `Quedan ${num(l.product.stock)}`}
                      </span>
                      {l.pace > 0 ? ` · vende ${num(l.pace)}/sem` : " · sin ventas recientes"}
                      {Math.abs(l.season - 1) >= 0.2 && ` · temporada ×${num(l.season)}`}
                      {coming > 0 && <span className="text-success">{` · +${num(coming)} en camino`}</span>}
                    </span>
                  </Checkbox>
                  <Input
                    size="sm"
                    type="number"
                    min={0}
                    className="w-24 shrink-0"
                    aria-label={`Cantidad de ${l.product.name}`}
                    placeholder="0"
                    endContent={<span className="text-xs text-soft-light">{packing(l).unit}</span>}
                    value={textOf(l)}
                    onValueChange={(v) => {
                      setTyped((t) => ({ ...t, [code]: v }));
                      setPicked((p) => ({ ...p, [code]: Number(v) > 0 }));
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            {whole && found.length > shown && (
              <Button size="sm" variant="flat" onPress={() => setShown((n) => n + PAGE)}>
                Mostrar más ({found.length - shown})
              </Button>
            )}
            <Button
              size="sm"
              variant="light"
              onPress={() => {
                setWhole(!whole);
                setSearch("");
                setShown(PAGE);
              }}
            >
              {whole ? "Ver solo los sugeridos" : `Ver todo ${group.key}`}
            </Button>
          </div>
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 bg-layer-3 py-2">
            <Input size="sm" aria-label="Proveedor" placeholder="Proveedor (opcional)" value={supplier} onValueChange={setSupplier} className="w-56 max-sm:w-full" />
            {suppliers.map((s) => (
              <Chip key={s} size="sm" variant={supplier === s ? "solid" : "flat"} className="cursor-pointer" onClick={() => setSupplier(s)}>
                {s}
              </Chip>
            ))}
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="light" onPress={() => onSnooze(group.items.map((s) => s.product.code))}>
                Ahora no
              </Button>
              <Button size="sm" color="primary" isDisabled={!chosen.length} isLoading={busy} onPress={createOrder}>
                Crear pedido ({chosen.length})
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
