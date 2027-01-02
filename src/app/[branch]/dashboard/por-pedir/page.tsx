"use client";

import BranchLink from "@/components/general/BranchLink";
import CardTitle from "@/components/home/CardTitle";
import { STOCK_RULES } from "@/data/stockRules";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import useInTransit from "@/hooks/useInTransit";
import useInventory from "@/hooks/useInventory";
import useOverrides from "@/hooks/useOverrides";
import usePairing from "@/hooks/usePairing";
import useProductLinks from "@/hooks/useProductLinks";
import useSales from "@/hooks/useSales";
import { authFetch } from "@/lib/auth-fetch";
import { useMemoryStore } from "@/store/memoryStore";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { matchProducts } from "@/utils/assistant";
import { caracasDay } from "@/utils/checkout.utils";
import { inOrderingSeason, upcomingEvent } from "@/utils/events";
import { cleanName } from "@/utils/orders.utils";
import { belowMinimum, ORDER_WEEKS, weeklyPace } from "@/utils/stock-minimums";
import { groupName, SNOOZE_DAYS, suggest } from "@/utils/suggestions";
import { categoryName, InventoryProduct } from "@/utils/inventory.utils";
import { groupRows, Side, StoreRow, transferable } from "@/utils/two-stores";
import { Button, Checkbox, Chip, Input } from "@heroui/react";
import { IconChevronDown, IconListCheck } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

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

/** Everything "Por pedir" knows about one store. `ready` once it can suggest; `error` if its server didn't answer. */
function useStore(branch: BusinessBranch) {
  const { snapshot, error } = useInventory(branch);
  const { sales, error: salesError } = useSales(branch);
  const { overrides } = useOverrides(branch);
  const pending = useInTransit(branch);
  const { snoozed, set: snooze } = useSnoozed(branch);
  const memory = useMemoryStore((s) => s.byBranch[branch]);
  const ready = !!snapshot && !!sales && pending !== undefined && !!snoozed;
  return { branch, products: snapshot?.products, sales, overrides, pending, snoozed, snooze, memory, ready, error: error || salesError };
}
type Store = ReturnType<typeof useStore>;
type Row = StoreRow<InventoryProduct>;

export default function ToOrderPage() {
  const laFria = useStore("la-fria");
  const colon = useStore("colon");
  const stores: Record<BusinessBranch, Store> = { "la-fria": laFria, colon };
  const [weeks, setWeeks] = useState(ORDER_WEEKS);
  const drafts = useOrderStore((s) => s.drafts);
  const links = useProductLinks();
  const pairing = usePairing("la-fria", laFria.products);

  useEffect(() => {
    useOrderStore.getState().loadDrafts();
    useMemoryStore.getState().load();
  }, []);

  // Both stores group by La Fría's rules (the named groups), so a product lands in one place.
  const groupOfProduct = (branch: BusinessBranch, p: InventoryProduct) =>
    groupName(p, STOCK_RULES["la-fria"] ?? [], (d) => categoryName(branch, d));

  const settled = [laFria, colon].every((s) => s.ready || s.error) && [laFria, colon].some((s) => s.ready);

  const data = useMemo(() => {
    if (!settled || !links || (!pairing.products && !colon.error)) return null;
    const byCode = (s: Store) => new Map((s.products ?? []).map((p) => [p.code, p]));
    const catalog = { "la-fria": byCode(laFria), colon: byCode(colon) };
    // Which products are the same one: the confirmed link, else the usual guess.
    const colonOf = new Map<string, string>();
    const friaOf = new Map<string, string>();
    for (const p of laFria.products ?? []) {
      const twin = pairing.twinFor(p);
      if (twin && !friaOf.has(twin.code)) {
        colonOf.set(p.code, twin.code);
        friaOf.set(twin.code, p.code);
      }
    }
    const idOf = (branch: BusinessBranch, code: string) => (branch === "la-fria" ? code : (friaOf.get(code) ?? `colon:${code}`));

    const suggested: Record<BusinessBranch, Map<string, Side<InventoryProduct>>> = { "la-fria": new Map(), colon: new Map() };
    for (const s of [laFria, colon]) {
      if (!s.ready) continue;
      const rows = belowMinimum(s.products!, STOCK_RULES[s.branch] ?? [], { sales: s.sales, overrides: s.overrides, orderWeeks: weeks });
      const inDrafts = drafts.flatMap((d) => d.product_keys.filter((k) => k.startsWith(`${s.branch}:`)).map((k) => k.slice(s.branch.length + 1)));
      for (const { suggestion } of suggest(rows, { sales: s.sales!, pending: s.pending ?? {}, skip: new Set([...s.snoozed!, ...inDrafts]) })) {
        suggested[s.branch].set(suggestion.product.code, suggestion);
      }
    }

    /** One product, both stores: what is suggested, plus the other store's figures beside it. */
    const rowOf = (id: string): Row => {
      const codes: Partial<Record<BusinessBranch, string>> = id.startsWith("colon:")
        ? { colon: id.slice(6) }
        : { "la-fria": id, colon: colonOf.get(id) };
      const sides: Row["sides"] = {};
      for (const b of BUSINESS_BRANCHES) {
        const product = catalog[b].get(codes[b] ?? "");
        if (!product) continue;
        const sold = stores[b].sales?.[product.code];
        sides[b] = suggested[b].get(product.code) ?? { product, need: 0, pace: weeklyPace(sold?.u ?? 0, 6, sold?.o ?? 0), season: 1, score: 0 };
      }
      const first = BUSINESS_BRANCHES.find((b) => sides[b])!;
      return { id, group: groupOfProduct(first, sides[first]!.product), sides };
    };

    const today = caracasDay(new Date());
    const ids = new Set(BUSINESS_BRANCHES.flatMap((b) => [...suggested[b].keys()].map((code) => idOf(b, code))));
    const result = groupRows([...ids].map(rowOf).filter((r) => BUSINESS_BRANCHES.every((b) => !r.sides[b] || inOrderingSeason(r.sides[b].product.code, today))));
    const allOfGroup = (group: string) =>
      [...new Set(BUSINESS_BRANCHES.flatMap((b) => (stores[b].products ?? []).filter((p) => groupOfProduct(b, p) === group).map((p) => idOf(b, p.code))))]
        .map(rowOf)
        .filter((r) => r.group === group);
    return { ...result, allOfGroup };
  }, [settled, links, pairing, laFria.products, laFria.sales, laFria.overrides, laFria.pending, laFria.snoozed, colon.products, colon.sales, colon.overrides, colon.pending, colon.snoozed, drafts, weeks]);

  const down = [laFria, colon].filter((s) => s.error);

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-3 min-h-0">
        <CardTitle
          Icon={IconListCheck}
          title="Por pedir"
          endContent={
            <>
              <Button as={BranchLink} href="/dashboard/minimos" size="sm" variant="flat">
                Ver todos
              </Button>
            </>
          }
        />
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
          {down.map((s) => (
            <p key={s.branch} className="text-sm text-danger">
              {BUSINESS_BRANCH_MAP[s.branch].title}: {s.error}
            </p>
          ))}
          {[laFria, colon].some((s) => s.pending === null) && <p className="text-xs text-warning">No se pudo revisar lo que ya está pedido: podría repetirse algo.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">¿Para cuánto tiempo quieres comprar?</p>
            {DURATIONS.map(([w, label]) => (
              <Button key={w} size="sm" color={weeks === w ? "primary" : "default"} variant={weeks === w ? "solid" : "flat"} aria-pressed={weeks === w} onPress={() => setWeeks(w)}>
                {label}
              </Button>
            ))}
          </div>
          {!data && down.length < 2 && (
            <div className="flex flex-col gap-2" aria-busy>
              <p className="text-xs text-soft-light">Revisando existencias y ventas de las dos tiendas…</p>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[66px] animate-pulse rounded-2xl bg-layer-3" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
          )}
          {data && data.groups.length > 0 && (
            <p className="text-xs text-soft-light">
              Abajo está lo que se está acabando, con la cantidad sugerida para ese tiempo. Cámbiala si quieres, desmarca lo que no vas a pedir y
              toca <b>Crear pedido</b>.
            </p>
          )}
          {data && !data.groups.length && <p className="py-10 text-center text-sm text-soft-light">Nada urgente por pedir. 🎉</p>}
          {data?.groups.map((g, i) => (
            <GroupCard
              key={`${weeks}:${g.key}`}
              group={g}
              stores={stores}
              weeks={weeks}
              startOpen={i === 0}
              allOfGroup={() => data.allOfGroup(g.key)}
            />
          ))}
          {data && (data.otherGroups > 0 || data.groups.length > 0) && (
            <p className="text-xs text-soft-light">
              Se muestran solo los grupos más importantes
              {data.otherGroups > 0 ? ` (hay ${data.otherGroups} más, que irán apareciendo al atender estos)` : ""}.
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

const PAGE = 40;
// Name on the left and one column per store on wide screens.
const COLUMNS = "lg:grid-cols-[minmax(0,1fr)_15rem_15rem]";
const DURATIONS = [[2, "2 semanas"], [4, "1 mes"], [6, "mes y medio"], [8, "2 meses"]] as const;
type Group = ReturnType<typeof groupRows<InventoryProduct>>["groups"][number];

const sidesOf = (r: Row) => BUSINESS_BRANCHES.flatMap((b) => (r.sides[b] ? [[b, r.sides[b]!] as const] : []));
const needed = (r: Row) => sidesOf(r).some(([, s]) => s.need > 0);
const nameOf = (r: Row) => cleanName(sidesOf(r)[0][1].product.name);

function GroupCard({
  group,
  stores,
  weeks,
  startOpen,
  allOfGroup,
}: {
  group: Group;
  stores: Record<BusinessBranch, Store>;
  weeks: number;
  startOpen: boolean;
  allOfGroup: () => Row[];
}) {
  const router = useBranchRouter();
  const [open, setOpen] = useState(startOpen);
  const event = upcomingEvent(group.key, caracasDay(new Date()));
  // What she changed: ticked or unticked, and typed quantities. Suggested rows start ticked.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [supplier, setSupplier] = useState("");
  const [busy, setBusy] = useState(false);
  const [whole, setWhole] = useState(false);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);

  // The whole group, on request: the suggested ones, then the others that are low, then the rest by sales.
  const everything = useMemo<Row[] | null>(() => {
    if (!whole) return null;
    const first = [...group.items, ...group.rest];
    const known = new Set(first.map((r) => r.id));
    const pace = (r: Row) => sidesOf(r).reduce((n, [, s]) => n + s.pace, 0);
    const others = allOfGroup()
      .filter((r) => !known.has(r.id))
      .sort((a, b) => pace(b) - pace(a) || a.id.localeCompare(b.id));
    return [...first, ...others];
  }, [whole, group]);

  const rows = everything ?? group.items;
  const found = search.trim()
    ? matchProducts(
        rows.map((r) => ({ code: sidesOf(r).map(([, s]) => s.product.code).join(" "), name: sidesOf(r).map(([, s]) => s.product.name).join(" "), r })),
        search,
      ).map((m) => m.r)
    : rows;
  const suggestedIds = useMemo(() => new Set(group.items.map((r) => r.id)), [group]);

  const memoryOf = (r: Row) => sidesOf(r).map(([b, s]) => stores[b].memory?.[s.product.code]).find(Boolean);
  // How she ordered the product last time (unit and pieces); without memory, by the piece.
  const packing = (r: Row) => {
    const m = memoryOf(r);
    const pieces = m?.pieces_per_unit ?? (m?.unit === "doc" ? 12 : undefined);
    const unit = m?.unit && pieces ? m.unit : "und";
    return { unit, units: (n: number) => (unit === "und" ? n : Math.ceil(n / pieces!)) };
  };
  const key = (r: Row, b: BusinessBranch) => `${r.id}|${b}`;
  const textOf = (r: Row, b: BusinessBranch) => typed[key(r, b)] ?? (r.sides[b]!.need > 0 ? String(packing(r).units(r.sides[b]!.need)) : "");
  const isOn = (r: Row) => picked[r.id] ?? (suggestedIds.has(r.id) && needed(r));
  const quantities = (r: Row) => sidesOf(r).map(([b, s]) => ({ b, s, qty: Number(textOf(r, b)) }));
  const chosen = rows.filter((r) => isOn(r) && quantities(r).some((q) => q.qty > 0));

  // Suppliers she used before for these products: a hint, never an obligation.
  const suppliers = [...new Set(group.items.flatMap((r) => memoryOf(r)?.last?.supplier || []))].slice(0, 3);

  const createOrder = async () => {
    setBusy(true);
    try {
      const store = useOrderStore.getState();
      await store.startNew();
      if (supplier.trim()) store.patchOrder({ supplier: supplier.trim() });
      const byUnit = new Map<string, Row[]>();
      for (const r of chosen) byUnit.set(packing(r).unit, [...(byUnit.get(packing(r).unit) ?? []), r]);
      for (const [unit, items] of byUnit) {
        await store.setManyQtys(
          // Both stores go on one line, even the one without a quantity, so the pair shows in the order.
          items.map((r) =>
            quantities(r).map(({ b, s, qty }) => ({
              p: { branch: b, code: s.product.code, name: s.product.name, group: categoryName(b, s.product.code.slice(0, 2)) },
              qty: qty > 0 ? qty : null,
            })),
          ),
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

  const snoozeAll = () => {
    for (const b of BUSINESS_BRANCHES) {
      const codes = group.items.flatMap((r) => (r.sides[b]?.need ? [r.sides[b]!.product.code] : []));
      if (codes.length) stores[b].snooze(codes);
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 rounded-2xl bg-layer-3 p-3">
      <button type="button" onClick={() => setOpen(!open)} className="-m-3 flex cursor-pointer items-center gap-2 rounded-2xl p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{group.key}</p>
          <p className="truncate text-xs text-soft-light">
            {group.items.length} sugeridos{group.out ? ` · ${group.out} agotados` : ""}
            {group.rest.length ? ` · ${group.rest.length} más por pedir` : ""}
            {!open && ` · ${group.items.slice(0, 2).map(nameOf).join(", ")}…`}
          </p>
        </div>
        <IconChevronDown size={18} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>

      {/* Always mounted so it can slide: the row height goes from 0 to its content (grid rows 0fr -> 1fr). */}
      <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
        <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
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
          <div className={`hidden gap-2 text-xs font-medium text-foreground-500 lg:grid ${COLUMNS}`} aria-hidden>
            <span className="pl-7">Producto</span>
            {BUSINESS_BRANCHES.map((b) => (
              <span key={b} className="flex justify-between px-2">
                <span>{BUSINESS_BRANCH_MAP[b].title}</span>
                <span className="w-24">Comprar</span>
              </span>
            ))}
          </div>
          <ul className="flex flex-col">
            {found.slice(0, whole ? shown : found.length).map((r) => (
              <li key={r.id} className={`grid gap-2 border-t border-light/5 py-1.5 lg:items-center ${COLUMNS}`}>
                <Checkbox
                  size="sm"
                  isSelected={isOn(r)}
                  onValueChange={(on) => setPicked((p) => ({ ...p, [r.id]: on }))}
                  classNames={{ base: "m-0 max-w-full items-center py-1", label: "min-w-0 flex-1" }}
                >
                  <span className="block text-sm">{nameOf(r)}</span>
                </Checkbox>
                {/* One column per store: what there is and how much to buy. */}
                <div className="grid grid-cols-2 gap-2 pl-7 lg:contents">
                  {BUSINESS_BRANCHES.map((b) => {
                    const s = r.sides[b];
                    const title = BUSINESS_BRANCH_MAP[b].title;
                    if (!s) {
                      return (
                        <div key={b} className="rounded-xl bg-layer-2 p-2 text-xs text-soft-light">
                          <p className="font-medium text-foreground-500 lg:hidden">{title}</p>
                          <p>No está unido a un producto de aquí</p>
                        </div>
                      );
                    }
                    const coming = stores[b].pending?.[s.product.code];
                    const way = coming ? coming.way + coming.deposit : 0;
                    const other = BUSINESS_BRANCHES.find((x) => x !== b)!;
                    const giver = r.sides[other];
                    const can = s.need > 0 && giver ? transferable(s.need, giver, weeks, stores[other].overrides[giver.product.code]?.min) : 0;
                    // A few pieces are not worth the trip.
                    const move = can >= s.need / 4 ? can : 0;
                    const weekly = s.pace >= 1 ? `Se venden ${num(Math.round(s.pace))} por semana` : s.pace > 0 ? "Se vende poco" : "No se ha vendido";
                    return (
                      <div key={b} className="flex flex-col gap-1 rounded-xl bg-layer-2 p-2 text-xs text-soft-light lg:grid lg:grid-cols-[minmax(0,1fr)_6rem] lg:items-center lg:gap-x-2">
                        <p className="font-medium text-foreground-500 lg:hidden">{title}</p>
                        <div>
                        <p className={s.product.stock <= 0 ? "text-sm text-danger" : s.need > 0 ? "text-sm text-warning" : "text-sm"}>
                          {s.product.stock <= 0 ? "Agotado" : `Quedan ${num(s.product.stock)}`}
                        </p>
                        <p>{weekly}</p>
                        {way > 0 && <p className="text-success">Ya vienen {num(way)}</p>}
                        </div>
                        <Input
                          size="sm"
                          type="number"
                          min={0}
                          aria-label={`Comprar de ${s.product.name} para ${title}`}
                          placeholder="0"
                          startContent={<span className="text-xs text-soft-light lg:hidden">Comprar</span>}
                          endContent={<span className="text-xs text-soft-light">{packing(r).unit}</span>}
                          value={textOf(r, b)}
                          onValueChange={(v) => {
                            setTyped((t) => ({ ...t, [key(r, b)]: v }));
                            if (Number(v) > 0) setPicked((p) => ({ ...p, [r.id]: true }));
                          }}
                        />
                        {move > 0 && (
                          // Tapping it leaves to buy only what the other store cannot send.
                          <button
                            type="button"
                            className="cursor-pointer text-left text-primary underline lg:col-span-2"
                            onClick={() => {
                              const rest = s.need - move;
                              setTyped((t) => ({ ...t, [key(r, b)]: rest > 0 ? String(packing(r).units(rest)) : "0" }));
                            }}
                          >
                            En {BUSINESS_BRANCH_MAP[other].title} sobran {num(move)}. Tocar si los vas a traer
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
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
              <Button size="sm" variant="light" onPress={snoozeAll}>
                Ahora no
              </Button>
              <Button size="sm" color="primary" isDisabled={!chosen.length} isLoading={busy} onPress={createOrder}>
                Crear pedido ({chosen.length})
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
