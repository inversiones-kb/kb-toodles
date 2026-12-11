"use client";

import CardTitle from "@/components/home/CardTitle";
import useInventory from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { categoryLabel, type InventoryProduct } from "@/utils/inventory.utils";
import type { Department, Family, FamilyEntry } from "@/utils/product-families";
import { Button, Chip, Select, SelectItem } from "@heroui/react";
import { IconCategory, IconChevronDown } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

// The AI proposes which products belong together (a "family": what she would reorder together); here the
// administrator moves what is wrong and confirms what is right. Confirmed products are never changed by the AI again.

type Props = { products: Map<string, InventoryProduct>; entries: FamilyEntry[]; names: string[]; onMove: (code: string, family: string, group?: string) => void };

/** Moves one product to a family: pick an existing name or type a new one. */
function MoveInput({ code, names, onMove }: { code: string; names: string[]; onMove: Props["onMove"] }) {
  const [value, setValue] = useState("");
  const commit = () => {
    const name = value.trim();
    if (name) onMove(code, name);
    setValue("");
  };
  return (
    <input
      list="family-names"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      onBlur={commit}
      placeholder="Mover a…"
      aria-label="Mover a otra familia"
      className="h-8 w-36 shrink-0 rounded-lg bg-layer-2 px-2 text-xs outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary max-sm:w-28"
      data-names={names.length}
    />
  );
}

function Member({ entry, product, names, onMove }: { entry: FamilyEntry; product?: InventoryProduct; names: string[]; onMove: Props["onMove"] }) {
  return (
    <li className="flex items-center gap-2 border-t border-light/5 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{product?.name ?? entry.c}</p>
        <p className="text-xs text-soft-light">
          {entry.c}
          {product ? ` · ${product.stock > 0 ? `${product.stock} en existencia` : "agotado"}` : ""}
          {entry.n ? ` · ${entry.n}` : ""}
        </p>
      </div>
      {entry.s === "ok" && <span className="text-xs text-success">confirmado</span>}
      <MoveInput code={entry.c} names={names} onMove={onMove} />
    </li>
  );
}

/** A card that slides open. Its members are only built the first time it opens (a department has hundreds of families). */
function FamilyCard({ title, subtitle, badge, members, startOpen, action, ...props }: Props & { title: string; subtitle: string; badge?: string; members: FamilyEntry[]; startOpen?: boolean; action?: { label: string; run: () => void } }) {
  const [mounted, setMounted] = useState(!!startOpen);
  const [open, setOpen] = useState(!!startOpen);
  const toggle = () => {
    if (mounted) return setOpen(!open);
    setMounted(true);
    // One frame closed first, so the first opening slides too.
    requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
  };
  return (
    <div className="flex shrink-0 flex-col gap-2 rounded-2xl bg-layer-3 p-3">
      <button type="button" onClick={toggle} className="-m-3 flex cursor-pointer items-center gap-2 rounded-2xl p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="truncate text-xs text-soft-light">{subtitle}</p>
        </div>
        {badge && <Chip size="sm" variant="flat" color="success">{badge}</Chip>}
        <IconChevronDown size={18} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
        <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
          {mounted && (
            <>
              {action && (
                <Button size="sm" color="primary" variant="flat" className="self-start" onPress={action.run}>
                  {action.label}
                </Button>
              )}
              <ul className="flex flex-col">
                {members.map((e) => (
                  <Member key={e.c} entry={e} product={props.products.get(e.c)} names={props.names} onMove={props.onMove} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function FamiliesPage() {
  const { branch } = useParams<{ branch: BusinessBranch }>();
  const inventory = useInventory(branch);
  const [dept, setDept] = useState("01");
  const [data, setData] = useState<Department | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setData(null);
    setError("");
    authFetch(`/api/product-families?branch=${branch}&dept=${dept}`)
      .then((r) => r.json())
      .then((d) => (d.success ? setData({ families: d.families, items: d.items }) : setError(d.message ?? "No se pudo cargar")))
      .catch(() => setError("Error de red"));
  }, [branch, dept]);
  useEffect(load, [load]);

  const products = useMemo(() => new Map((inventory.snapshot?.products ?? []).map((p) => [p.code, p])), [inventory.snapshot]);
  const departments = useMemo(() => [...new Set((inventory.snapshot?.products ?? []).map((p) => p.code.slice(0, 2)))].sort(), [inventory.snapshot]);

  /** Saves a decision and shows it right away; if it fails the screen goes back to what is saved. */
  const save = async (body: { moves?: { code: string; family: string; group?: string }[]; confirm?: string[] }) => {
    const res = await authFetch(`/api/product-families?branch=${branch}&dept=${dept}`, { method: "PUT", body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) toast.error("No se pudo guardar");
    load();
  };

  const { review, groups, unplaced } = useMemo(() => {
    if (!data) return { review: [], groups: [], unplaced: 0 };
    const byFamily = new Map<string, FamilyEntry[]>();
    const review: FamilyEntry[] = [];
    for (const e of data.items) {
      if (e.s === "review" || !e.f) review.push(e);
      else byFamily.set(e.f, [...(byFamily.get(e.f) ?? []), e]);
    }
    const byGroup = new Map<string, { family: Family; members: FamilyEntry[] }[]>();
    for (const family of data.families) {
      const members = byFamily.get(family.name);
      if (members) byGroup.set(family.group, [...(byGroup.get(family.group) ?? []), { family, members }]);
    }
    const groups = [...byGroup].map(([name, families]) => ({ name, families: families.sort((a, b) => b.members.length - a.members.length), total: families.reduce((n, f) => n + f.members.length, 0) })).sort((a, b) => b.total - a.total);
    const placed = new Set(data.items.map((e) => e.c));
    const unplaced = [...products.values()].filter((p) => p.code.startsWith(dept) && !placed.has(p.code)).length;
    return { review, groups, unplaced };
  }, [data, products, dept]);

  const names = useMemo(() => (data?.families ?? []).map((f) => f.name).sort(), [data]);
  const onMove = (code: string, family: string, group?: string) => save({ moves: [{ code, family, group }] });

  return (
    <main className="flex h-full gap-5">
      <section className="flex h-full min-h-0 w-full flex-col gap-3 rounded-3xl bg-layer-2 p-3">
        <CardTitle Icon={IconCategory} title="Grupos de productos" />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <p className="text-xs text-soft-light">
            Toodles propone qué productos se piden juntos. Mueve los que estén mal (escribe el nombre de la familia) y confirma los grupos que estén bien:
            lo confirmado no se vuelve a cambiar solo.
          </p>
          <Select size="sm" label="Departamento" selectedKeys={[dept]} onSelectionChange={(k) => setDept([...k][0] ? String([...k][0]) : dept)} className="max-w-xs" disallowEmptySelection>
            {(departments.length ? departments : ["01"]).map((d) => (
              <SelectItem key={d}>{categoryLabel(branch, d)}</SelectItem>
            ))}
          </Select>
          {error && <p className="text-sm text-danger">{error}</p>}
          {!data && !error && (
            <div className="flex flex-col gap-2" aria-busy>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[58px] animate-pulse rounded-2xl bg-layer-3" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
          )}
          {data && !data.items.length && <p className="py-10 text-center text-sm text-soft-light">Este departamento todavía no tiene familias propuestas.</p>}
          {data && unplaced > 0 && data.items.length > 0 && <p className="text-xs text-soft-light">{unplaced} productos todavía sin proponer.</p>}
          <datalist id="family-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          {review.length > 0 && (
            <FamilyCard title="Por revisar" subtitle={`${review.length} productos que no se pudieron ubicar con seguridad`} members={review} products={products} entries={review} names={names} onMove={onMove} startOpen />
          )}
          {groups.map((g) => (
            <section key={g.name} className="flex flex-col gap-2">
              <h2 className="pt-2 text-xs font-medium uppercase tracking-wide text-soft-light">
                {g.name} · {g.total}
              </h2>
              {g.families.map(({ family, members }) => {
                const proposed = members.filter((m) => m.s === "ai").length;
                return (
                  <FamilyCard
                    key={family.name}
                    title={family.name}
                    subtitle={`${members.length} productos${proposed ? ` · ${proposed} sin confirmar` : ""}`}
                    badge={proposed === 0 ? "confirmada" : undefined}
                    members={members}
                    products={products}
                    entries={members}
                    names={names}
                    onMove={onMove}
                    action={proposed ? { label: "Confirmar familia", run: () => save({ confirm: [family.name] }) } : undefined}
                  />
                );
              })}
            </section>
          ))}
        </div>
      </section>
    </main>
  );
}
