"use client";

import CardTitle from "@/components/home/CardTitle";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { MisplacedCase, RegroupCase } from "@/utils/product-misplaced";
import { Button } from "@heroui/react";
import { IconChevronRight, IconListCheck } from "@tabler/icons-react";
import clsx from "clsx";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

// Products that look filed in the wrong group. Two kinds: the same product in a different group in the other store
// (grouped in clusters: one tap moves a whole cluster) and products whose own name says another family of this store.

type Cluster = { key: string; from: string; to: string; items: MisplacedCase[] };

function ClusterCard({ cluster, other, busy, onMove, onKeep }: { cluster: Cluster; other: string; busy: boolean; onMove: (items: MisplacedCase[]) => void; onKeep: (items: MisplacedCase[]) => void }) {
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const chosen = cluster.items.filter((c) => !skip.has(c.code));
  return (
    <div className="rounded-2xl bg-layer-3 px-3.5 py-3">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-start justify-between gap-3 text-left">
        <span className="text-sm">
          <span className="font-medium">{cluster.from || "Sin grupo"}</span> <span className="text-soft-light">aquí</span>
          <span className="px-1.5 text-soft-light">→</span>
          <span className="font-medium">{cluster.to}</span> <span className="text-soft-light">en {other}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-soft-light">
          {cluster.items.length} <IconChevronRight size={14} className={clsx("transition-transform duration-200", open && "rotate-90")} />
        </span>
      </button>
      <div className={clsx("grid transition-[grid-template-rows] duration-200 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">
          <div className="flex flex-col pt-2">
            {cluster.items.map((c) => (
              <label key={c.code} className="flex cursor-pointer items-start gap-2 border-t border-light/[0.06] py-2">
                <input type="checkbox" className="mt-1" checked={!skip.has(c.code)} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(c.code)) n.delete(c.code); else n.add(c.code); return n; })} />
                <span className="min-w-0 text-sm">
                  {c.name}
                  <span className="block text-xs text-soft-light">
                    {c.from?.family} → {c.to.family}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pt-3">
        <Button size="sm" color="primary" isDisabled={busy || !chosen.length} onPress={() => onMove(chosen)}>
          Mover {chosen.length} a «{cluster.to}»
        </Button>
        <Button size="sm" variant="flat" isDisabled={busy} onPress={() => onKeep(cluster.items)}>
          Así está bien
        </Button>
      </div>
    </div>
  );
}

export default function ReviewPage() {
  const { branch } = useParams<{ branch: BusinessBranch }>();
  const other = BUSINESS_BRANCH_MAP[BUSINESS_BRANCHES.find((b) => b !== branch)!].title;
  const [cases, setCases] = useState<MisplacedCase[] | null>(null);
  const [families, setFamilies] = useState<RegroupCase[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setCases(null);
    setError("");
    authFetch(`/api/product-families/misplaced?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => (d.success ? (setCases(d.cases), setFamilies(d.families ?? [])) : setError(d.message ?? "No se pudo cargar")))
      .catch(() => setError("Error de red"));
  }, [branch]);
  useEffect(load, [load]);

  const { clusters, byName } = useMemo(() => {
    const map = new Map<string, Cluster>();
    for (const c of (cases ?? []).filter((x) => x.reason === "pareja")) {
      const key = `${c.from?.group}→${c.to.group}`;
      map.set(key, { key, from: c.from?.group ?? "", to: c.to.group, items: [...(map.get(key)?.items ?? []), c] });
    }
    return { clusters: [...map.values()].sort((a, b) => b.items.length - a.items.length), byName: (cases ?? []).filter((x) => x.reason === "nombre") };
  }, [cases]);

  /** A whole family to another group (or, keeping it, so it is not proposed again). */
  const regroup = async (c: RegroupCase, keep: boolean) => {
    setBusy(true);
    const res = await authFetch(`/api/product-families?branch=${branch}&dept=${c.dept}`, { method: "PUT", body: JSON.stringify({ regroup: [{ family: c.family, group: keep ? c.from : c.to }] }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast.error("No se pudo guardar");
    toast.success(keep ? "Listo, se queda como está" : `«${c.family}» pasó a «${c.to}»`);
    setFamilies((prev) => prev.filter((f) => !(f.dept === c.dept && f.family === c.family)));
  };

  /** Saves per department (the data is kept that way) and shows what is left. */
  const apply = async (items: MisplacedCase[], keep: boolean) => {
    setBusy(true);
    const perDept = new Map<string, { code: string; family: string; group?: string }[]>();
    for (const c of items) {
      const target = keep ? c.from! : c.to;
      perDept.set(c.dept, [...(perDept.get(c.dept) ?? []), { code: c.code, family: target.family, group: target.group }]);
    }
    let failed = false;
    for (const [dept, all] of perDept) {
      for (let i = 0; i < all.length; i += 400) {
        const res = await authFetch(`/api/product-families?branch=${branch}&dept=${dept}`, { method: "PUT", body: JSON.stringify({ moves: all.slice(i, i + 400) }) }).catch(() => null);
        if (!res?.ok) failed = true;
      }
    }
    setBusy(false);
    if (failed) toast.error("Algo no se pudo guardar");
    else toast.success(keep ? "Listo, se queda como está" : `${items.length} productos movidos`);
    const done = new Set(items.map((c) => c.code));
    setCases((prev) => (failed ? prev : (prev ?? []).filter((c) => !done.has(c.code))));
    if (failed) load();
  };

  return (
    <main className="flex h-full gap-5">
      <section className="flex h-full min-h-0 w-full flex-col gap-3 rounded-3xl bg-layer-2 p-3">
        <CardTitle Icon={IconListCheck} title="Revisar clasificación" />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <Link href={`/${branch}/dashboard/grupos`} className="self-start text-xs text-primary">
            ← Volver a Grupos
          </Link>
          <p className="text-xs text-soft-light">
            Estos productos parecen estar en otro grupo. Abre uno para ver sus productos, quita los que no quieras mover y toca «Mover». «Así está bien» los deja
            como están y no vuelven a salir.
          </p>
          {error && <p className="text-sm text-danger">{error}</p>}
          {!cases && !error && (
            <div className="flex flex-col gap-2" aria-busy>
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[58px] animate-pulse rounded-2xl bg-layer-3" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
          )}
          {cases && !cases.length && !families.length && <p className="py-10 text-center text-sm text-soft-light">No hay nada por revisar.</p>}

          {families.length > 0 && (
            <>
              <h2 className="pt-2 text-xs font-medium uppercase tracking-wide text-soft-light">Familias en el grupo equivocado · {families.length}</h2>
              {families.map((c) => (
                <div key={`${c.dept}:${c.family}`} className="rounded-2xl bg-layer-3 px-3.5 py-3">
                  <p className="text-sm">
                    {c.family} <span className="text-xs text-soft-light">· {c.count} {c.count === 1 ? "producto" : "productos"}</span>
                  </p>
                  <p className="pb-2 text-xs text-soft-light">
                    Ahora: {c.from}
                    <br />
                    Mejor: {c.to}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" color="primary" isDisabled={busy} onPress={() => regroup(c, false)}>
                      Mover al grupo «{c.to}»
                    </Button>
                    <Button size="sm" variant="flat" isDisabled={busy} onPress={() => regroup(c, true)}>
                      Así está bien
                    </Button>
                  </div>
                </div>
              ))}
            </>
          )}

          {byName.length > 0 && (
            <>
              <h2 className="pt-2 text-xs font-medium uppercase tracking-wide text-soft-light">Su nombre dice otra familia · {byName.length}</h2>
              {byName.map((c) => (
                <div key={c.code} className="rounded-2xl bg-layer-3 px-3.5 py-3">
                  <p className="text-sm">{c.name}</p>
                  <p className="pb-2 text-xs text-soft-light">
                    Ahora: {c.from?.group} › {c.from?.family}
                    <br />
                    Mejor: {c.to.group} › {c.to.family}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" color="primary" isDisabled={busy} onPress={() => apply([c], false)}>
                      Mover
                    </Button>
                    <Button size="sm" variant="flat" isDisabled={busy} onPress={() => apply([c], true)}>
                      Así está bien
                    </Button>
                  </div>
                </div>
              ))}
            </>
          )}

          {clusters.length > 0 && (
            <>
              <h2 className="pt-2 text-xs font-medium uppercase tracking-wide text-soft-light">Mismo producto, distinto grupo en {other} · {clusters.reduce((n, c) => n + c.items.length, 0)}</h2>
              {clusters.map((c) => (
                <ClusterCard key={c.key} cluster={c} other={other} busy={busy} onMove={(items) => apply(items, false)} onKeep={(items) => apply(items, true)} />
              ))}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
