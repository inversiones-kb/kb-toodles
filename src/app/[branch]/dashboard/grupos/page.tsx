"use client";

import AliasSheet from "@/components/inventory/AliasSheet";
import CardTitle from "@/components/home/CardTitle";
import useInventory from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { categoryLabel, type InventoryProduct } from "@/utils/inventory.utils";
import type { Department, Family, FamilyEntry } from "@/utils/product-families";
import { Autocomplete, AutocompleteItem, Button, Chip } from "@heroui/react";
import { IconCategory, IconChevronDown } from "@tabler/icons-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

// The AI proposes which products belong together (a "family": what she would reorder together); here the
// administrator moves what is wrong and confirms what is right. Confirmed products are never changed by the AI again.

type Props = {
  products: Map<string, InventoryProduct>;
  entries: FamilyEntry[];
  names: string[];
  onMove: (code: string, family: string, group?: string) => void;
};

/** Moves one product to a family. Nothing happens by typing or leaving the box: a visible button moves it (to an existing
 * family) or creates the new family (in the group it is in now), so a half-typed name never makes a family. */
function MoveInput({ code, names, group, onMove }: { code: string; names: string[]; group?: string; onMove: Props["onMove"] }) {
  const [value, setValue] = useState("");
  const [newGroup, setNewGroup] = useState("");
  const name = value.trim();
  const existing = names.find((n) => n.toLowerCase() === name.toLowerCase());
  // A new family needs a group: the one it is in now, or (for products without family) the one she types.
  const needsGroup = !!name && !existing && !group;
  const ready = !!name && (!!existing || !!group || !!newGroup.trim());
  const commit = () => {
    if (!ready) return;
    onMove(code, existing ?? name, existing ? undefined : group || newGroup.trim());
    setValue("");
    setNewGroup("");
  };
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
      <input
        list="family-names"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        placeholder="Mover a la familia…"
        aria-label="Mover a una familia"
        className="h-8 w-40 rounded-lg bg-layer-2 px-2 text-xs outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary max-sm:w-32"
      />
      {needsGroup && (
        <input
          list="group-names"
          value={newGroup}
          onChange={(e) => setNewGroup(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          placeholder="Su grupo…"
          aria-label="Grupo de la familia nueva"
          className="h-8 w-32 rounded-lg bg-layer-2 px-2 text-xs outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary"
        />
      )}
      {name && (
        <Button size="sm" color={existing ? "primary" : "default"} isDisabled={!ready} className="h-8 min-w-0 px-2 text-xs" onPress={commit}>
          {existing ? "Mover" : "Crear familia"}
        </Button>
      )}
    </div>
  );
}

function Member({ entry, product, names, group, onMove }: { entry: FamilyEntry; product?: InventoryProduct; names: string[]; group?: string; onMove: Props["onMove"] }) {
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
      <MoveInput code={entry.c} names={names} group={group} onMove={onMove} />
    </li>
  );
}

/** The whole family to another group: pick an existing group or type a new one, then press the button. */
function GroupMove({ current, onMove, onMerge, self, names }: { current: string; onMove: (group: string) => void; onMerge: (into: string) => void; self: string; names: string[] }) {
  const [into, setInto] = useState("");
  const target = names.find((n) => n.toLowerCase() === into.trim().toLowerCase() && n.toLowerCase() !== self.toLowerCase());
  const [value, setValue] = useState("");
  const name = value.trim();
  const same = name.toLowerCase() === current.toLowerCase();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <input
          list="group-names"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={`Grupo: ${current}. Cambiar a…`}
          aria-label="Mover la familia a otro grupo"
          className="h-8 min-w-0 flex-1 rounded-lg bg-layer-2 px-2 text-xs outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary"
        />
        {name && !same && (
          <Button
            size="sm"
            color="primary"
            className="h-8 min-w-0 px-2 text-xs"
            onPress={() => {
              onMove(name);
              setValue("");
            }}
          >
            Mover al grupo
          </Button>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          list="family-names"
          value={into}
          onChange={(e) => setInto(e.target.value)}
          placeholder="Juntar todos sus productos en la familia…"
          aria-label="Juntar esta familia en otra"
          className="h-8 min-w-0 flex-1 rounded-lg bg-layer-2 px-2 text-xs outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary"
        />
        {target && (
          <Button
            size="sm"
            color="primary"
            className="h-8 min-w-0 px-2 text-xs"
            onPress={() => {
              onMerge(target);
              setInto("");
            }}
          >
            Juntar
          </Button>
        )}
      </div>
    </div>
  );
}

/** A card that slides open. Its members are only built the first time it opens (a department has hundreds of families). */
function FamilyCard({
  title,
  subtitle,
  badge,
  members,
  action,
  groupMove,
  otherNames,
  ...props
}: Props & {
  otherNames?: () => void;
  groupMove?: {
    current: string;
    onMove: (group: string) => void;
    onMerge: (into: string) => void;
    self: string;
  };
  title: string;
  subtitle: string;
  badge?: string;
  members: FamilyEntry[];
  action?: { label: string; run: () => void };
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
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
        {badge && (
          <Chip size="sm" variant="flat" color="success">
            {badge}
          </Chip>
        )}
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
              {otherNames && (
                <Button size="sm" variant="flat" className="self-start" onPress={otherNames}>
                  Otros nombres de la familia
                </Button>
              )}
              {groupMove && <GroupMove current={groupMove.current} onMove={groupMove.onMove} onMerge={groupMove.onMerge} self={groupMove.self} names={props.names} />}
              <ul className="flex flex-col">
                {members.map((e) => (
                  <Member key={e.c} entry={e} product={props.products.get(e.c)} names={props.names} group={groupMove?.current} onMove={props.onMove} />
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
  const save = async (body: {
    moves?: { code: string; family: string; group?: string }[];
    confirm?: string[];
    regroup?: { family: string; group: string }[];
    merge?: { from: string; into: string }[];
  }) => {
    const res = await authFetch(`/api/product-families?branch=${branch}&dept=${dept}`, { method: "PUT", body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) toast.error("No se pudo guardar");
    load();
  };

  const [q, setQ] = useState("");
  const [naming, setNaming] = useState<{ level: "f" | "g"; name: string } | null>(null);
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
    const groups = [...byGroup]
      .map(([name, families]) => ({
        name,
        families: families.sort((a, b) => b.members.length - a.members.length),
        total: families.reduce((n, f) => n + f.members.length, 0),
      }))
      .sort((a, b) => b.total - a.total);
    const placed = new Set(data.items.map((e) => e.c));
    const unplaced = [...products.values()].filter((p) => p.code.startsWith(dept) && !placed.has(p.code)).length;
    return { review, groups, unplaced };
  }, [data, products, dept]);

  /** With a search, only what matches (product, code, family or group): families stay folded, narrowed to the matches. */
  const { searched, unsure } = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return { searched: null, unsure: review };
    const hit = (e: FamilyEntry, names = "") => {
      const p = products.get(e.c);
      const text = `${p?.name ?? ""} ${p?.aliases?.join(" ") ?? ""} ${e.c} ${names}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
    const searched = groups
      .map((g) => {
        const families = g.families.map((f) => ({ ...f, members: f.members.filter((e) => hit(e, `${f.family.name} ${g.name}`)) })).filter((f) => f.members.length);
        return { ...g, families, total: families.reduce((n, f) => n + f.members.length, 0) };
      })
      .filter((g) => g.families.length);
    return { searched, unsure: review.filter((e) => hit(e)) };
  }, [q, groups, review, products]);

  const names = useMemo(() => {
    const used = new Set((data?.items ?? []).map((e) => e.f));
    return (data?.families ?? [])
      .filter((f) => used.has(f.name))
      .map((f) => f.name)
      .sort();
  }, [data]);
  const groupNames = useMemo(() => [...new Set((data?.families ?? []).map((f) => f.group))].sort(), [data]);
  const regroup = (family: string, group: string) => save({ regroup: [{ family, group }] });
  const merge = (from: string, into: string) => save({ merge: [{ from, into }] });
  const onMove = (code: string, family: string, group?: string) => save({ moves: [{ code, family, group }] });

  return (
    <main className="flex h-full gap-5">
      <section className="flex h-full min-h-0 w-full flex-col gap-3 rounded-3xl bg-layer-2 p-3">
        <CardTitle Icon={IconCategory} title="Grupos de productos" />
        <Link href={`/${branch}/dashboard/grupos/revisar`} className="self-start text-xs text-primary">
          Revisar productos mal clasificados →
        </Link>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden">
          <p className="text-xs text-soft-light">
            Toodles propone qué productos se piden juntos. Mueve los que estén mal (escribe el nombre de la familia) y confirma las familias que estén bien: lo confirmado no se vuelve a cambiar solo.
          </p>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar producto, código o familia…"
              aria-label="Buscar en este departamento"
              className="h-12 w-full min-w-0 shrink-0 rounded-xl bg-layer-3 px-3 text-sm outline-none placeholder:text-soft-light focus:ring-1 focus:ring-primary sm:flex-1"
            />
            <Autocomplete size="sm" aria-label="Departamento" selectedKey={dept} onSelectionChange={(k) => k != null && setDept(String(k))} className="w-full shrink-0 sm:w-80" inputProps={{ classNames: { inputWrapper: "h-12" } }} isClearable={false} listboxProps={{ emptyContent: "Sin resultados" }}>
              {(departments.length ? departments : ["01"]).map((d) => (
                <AutocompleteItem key={d}>{categoryLabel(branch, d)}</AutocompleteItem>
              ))}
            </Autocomplete>
          </div>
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
          <datalist id="group-names">
            {groupNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <datalist id="family-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          {(searched ?? groups).map((g) => (
            <section key={g.name} className="flex shrink-0 flex-col gap-2 rounded-3xl border-2 border-light/15 p-2">
              <div className="flex items-center justify-between gap-2 px-2 pt-1">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{g.name}</h2>
                  <p className="text-xs text-soft-light">
                    Grupo · {g.families.length} {g.families.length === 1 ? "familia" : "familias"} · {g.total} productos
                  </p>
                </div>
                <Button size="sm" variant="flat" className="shrink-0" onPress={() => setNaming({ level: "g", name: g.name })}>
                  Otros nombres del grupo
                </Button>
              </div>
              {g.families.map(({ family, members }) => {
                const proposed = members.filter((m) => m.s === "ai").length;
                return (
                  <FamilyCard
                    key={`${family.name}:${searched ? 1 : 0}`}
                    title={family.name}
                    subtitle={`${members.length} ${searched ? "coinciden" : "productos"}${proposed ? ` · ${proposed} sin confirmar` : ""}`}
                    badge={proposed === 0 ? "confirmada" : undefined}
                    members={members}
                    products={products}
                    entries={members}
                    names={names}
                    onMove={onMove}
                    otherNames={() => setNaming({ level: "f", name: family.name })}
                    groupMove={{
                      current: family.group,
                      self: family.name,
                      onMove: (g) => regroup(family.name, g),
                      onMerge: (into) => merge(family.name, into),
                    }}
                    action={
                      proposed
                        ? {
                            label: "Confirmar familia",
                            run: () => save({ confirm: [family.name] }),
                          }
                        : undefined
                    }
                  />
                );
              })}
            </section>
          ))}
          {unsure.length > 0 && (
            <FamilyCard
              key={searched ? "search" : "all"}
              title="Por revisar"
              subtitle={`${unsure.length} productos que no se pudieron ubicar con seguridad`}
              members={unsure}
              products={products}
              entries={unsure}
              names={names}
              onMove={onMove}
            />
          )}
          {searched && !searched.length && !unsure.length && <p className="py-6 text-center text-sm text-soft-light">Ningún producto de este departamento coincide. Prueba con otro departamento.</p>}
        </div>
      </section>
      {naming && <AliasSheet branch={branch} aliasKey={`${naming.level}|${dept}|${naming.name}`} title={`${naming.level === "g" ? "Grupo" : "Familia"}: ${naming.name}`} onClose={() => setNaming(null)} />}
    </main>
  );
}
