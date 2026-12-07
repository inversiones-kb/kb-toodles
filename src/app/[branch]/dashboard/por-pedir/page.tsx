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
import { upcomingEvent } from "@/utils/events";
import { categoryName } from "@/utils/inventory.utils";
import { cleanName } from "@/utils/orders.utils";
import { belowMinimum, ORDER_WEEKS } from "@/utils/stock-minimums";
import { SNOOZE_DAYS, Suggestion, SuggestionGroup, suggestGroups } from "@/utils/suggestions";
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

  const result = useMemo(() => {
    if (!rules || !snapshot || !sales || pending === undefined || !snoozed) return null;
    const rows = belowMinimum(snapshot.products, rules, { sales, overrides, orderWeeks: weeks });
    const inDrafts = drafts.flatMap((d) => d.product_keys.filter((k) => k.startsWith(`${branch}:`)).map((k) => k.slice(branch.length + 1)));
    return suggestGroups(rows, {
      sales,
      pending: pending ?? {},
      skip: new Set([...snoozed, ...inDrafts]),
      // A named group of the rules (Pointer, Lapiceros…), else the department.
      groupOf: (r) => (r.rule.words ? r.rule.label : categoryName(branch, r.product.code.slice(0, 2))),
    });
  }, [rules, snapshot, sales, pending, snoozed, overrides, drafts, branch, weeks]);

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
            <GroupCard key={`${branch}:${weeks}:${g.key}`} branch={branch} group={g} memory={memory} startOpen={i === 0} onSnooze={snooze} />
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

function GroupCard({
  branch,
  group,
  memory,
  startOpen,
  onSnooze,
}: {
  branch: BusinessBranch;
  group: SuggestionGroup<Product>;
  memory: ReturnType<typeof useMemoryStore.getState>["byBranch"][BusinessBranch];
  startOpen: boolean;
  onSnooze: (codes: string[]) => void;
}) {
  const router = useBranchRouter();
  const [open, setOpen] = useState(startOpen);
  const event = upcomingEvent(group.key, caracasDay(new Date()));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [supplier, setSupplier] = useState("");
  const [busy, setBusy] = useState(false);

  // How she ordered each product last time (unit and pieces); without memory, by the piece.
  const packing = (s: Suggestion<Product>) => {
    const m = memory?.[s.product.code];
    const pieces = m?.pieces_per_unit ?? (m?.unit === "doc" ? 12 : undefined);
    const unit = m?.unit && pieces ? m.unit : "und";
    return { unit, qty: unit === "und" ? s.need : Math.ceil(s.need / pieces!) };
  };
  const qtyOf = (s: Suggestion<Product>) => Number(typed[s.product.code] ?? packing(s).qty) || 0;
  const chosen = group.items.filter((s) => !off.has(s.product.code) && qtyOf(s) > 0);

  // Suppliers she used before for these products: a hint, never an obligation.
  const suppliers = [...new Set(group.items.flatMap((s) => memory?.[s.product.code]?.last?.supplier || []))].slice(0, 3);

  const createOrder = async () => {
    setBusy(true);
    try {
      const store = useOrderStore.getState();
      await store.startNew();
      if (supplier.trim()) store.patchOrder({ supplier: supplier.trim() });
      const byUnit = new Map<string, Suggestion<Product>[]>();
      for (const s of chosen) byUnit.set(packing(s).unit, [...(byUnit.get(packing(s).unit) ?? []), s]);
      for (const [unit, items] of byUnit) {
        await store.setManyQtys(
          items.map((s) => [
            { p: { branch, code: s.product.code, name: s.product.name, group: categoryName(branch, s.product.code.slice(0, 2)) }, qty: qtyOf(s) },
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
            {group.items.length} productos{group.out ? ` · ${group.out} agotados` : ""}
            {group.more ? ` · ${group.more} más en mínimos` : ""}
            {!open && ` · ${group.items.slice(0, 2).map((s) => cleanName(s.product.name)).join(", ")}…`}
          </p>
        </div>
        <IconChevronDown size={18} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      {open && (
        <>
          {event && <p className="text-xs text-warning">{event}</p>}
          <ul className="flex flex-col">
            {group.items.map((s) => {
              const code = s.product.code;
              const { unit } = packing(s);
              return (
                <li key={code} className="flex items-center gap-2 border-t border-light/5 py-1.5">
                  <Checkbox
                    size="sm"
                    aria-label={`Incluir ${s.product.name}`}
                    isSelected={!off.has(code)}
                    onValueChange={(on) => setOff((prev) => {
                      const next = new Set(prev);
                      if (on) next.delete(code);
                      else next.add(code);
                      return next;
                    })}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{cleanName(s.product.name)}</p>
                    <p className="text-xs text-soft-light">
                      <span className={s.product.stock <= 0 ? "text-danger" : "text-warning"}>
                        {s.product.stock <= 0 ? "Agotado" : `Quedan ${num(s.product.stock)}`}
                      </span>
                      {` · vende ${num(s.pace)}/sem`}
                      {Math.abs(s.season - 1) >= 0.2 && ` · temporada ×${num(s.season)}`}
                    </p>
                  </div>
                  <Input
                    size="sm"
                    type="number"
                    min={0}
                    className="w-24 shrink-0"
                    aria-label={`Cantidad de ${s.product.name}`}
                    endContent={<span className="text-xs text-soft-light">{unit}</span>}
                    value={typed[code] ?? String(packing(s).qty)}
                    onValueChange={(v) => setTyped((t) => ({ ...t, [code]: v }))}
                  />
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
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
