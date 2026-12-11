"use client";

import type { ProductLink } from "@/app/api/product-links/route";
import useInventory from "@/hooks/useInventory";
import useSales from "@/hooks/useSales";
import { authFetch } from "@/lib/auth-fetch";
import { normalize, pairKey } from "@/utils/assistant";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { moneyFormatter } from "@/utils/formatters";
import { arrivalGap, brandOf, byArrival, indexByBrand, indexForShortlist, isActive, missingBrand, type LinkSuggestion } from "@/utils/product-links.utils";
import type { SalesInfo } from "@/utils/stock-minimums";
import { Button, Spinner } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

// The administrator links each Colón product to its La Fría twin, and fixes wrong ones. Lives as long as the two catalogs differ.
type Pair = { colon: string; fria: string | null };
type Sales = Record<string, SalesInfo> | undefined;

const SHOWN = 15;
const MIN_SALES = 5; // sales in 6 months for a pending product to be worth her time now
const num = (n: number) => moneyFormatter.format(n).replace(/,00$/, "");
const group = <T extends InventoryProduct>(list: T[]) => {
  const m = new Map<string, T[]>();
  for (const p of list) m.set(pairKey(p.name), [...(m.get(pairKey(p.name)) ?? []), p]);
  return m;
};
const words = (p: InventoryProduct) => new Set(pairKey(p.name).split(" "));

/** La Fría products that look like this Colón one by name: same key first, else the most shared words. */
function candidatesOf(c: InventoryProduct, fria: InventoryProduct[], friaByKey: Map<string, InventoryProduct[]>) {
  const same = friaByKey.get(pairKey(c.name));
  if (same) return [...same].sort((a, b) => Math.abs(a.price - c.price) - Math.abs(b.price - c.price)).slice(0, 5);
  const mine = words(c);
  return fria
    .map((f) => {
      const theirs = words(f);
      const shared = [...mine].filter((w) => theirs.has(w)).length;
      return { f, score: shared / (mine.size + theirs.size - shared) };
    })
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.f);
}

/** Stock and what it sold in the last 6 months: tells a live product from a discontinued one. */
function Meta({ p, sales }: { p: InventoryProduct; sales: Sales }) {
  const s = sales?.[p.code];
  return (
    <>
      {p.stock > 0 ? <span className="text-success">{num(p.stock)} en existencia</span> : "sin existencia"} ·{" "}
      {s?.n ? `vendió ${num(s.u)} en 6 meses (${s.n} ventas)` : "sin ventas en 6 meses"}
      {p.entry_date && ` · última entrada ${p.entry_date.split("-").reverse().join("/")}`}
    </>
  );
}

function PriceNote({ colon, fria }: { colon: number; fria: number }) {
  if (fria > colon) return <span className="text-warning"> · Colón más barato: probable error</span>;
  if (fria < colon) return <span className="text-foreground-400"> · Colón más caro (normal)</span>;
  return null;
}

function Twin({ f, c, sales, tag, owner, onPick }: { f: InventoryProduct; c: InventoryProduct; sales: Sales; tag?: string; owner?: string; onPick: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-layer-3 p-2">
      <div className="flex-1 text-sm">
        {tag && <p className="text-xs text-primary">{tag}</p>}
        <p>{f.name}</p>
        <p className="text-xs text-foreground-500">
          La Fría · {f.code} · {num(f.price)} $ · <Meta p={f} sales={sales} />
          <PriceNote colon={c.price} fria={f.price} />
        </p>
        {arrivalGap(c, f) !== null && <p className="text-xs text-success">Última entrada con {arrivalGap(c, f)} días de diferencia</p>}
        {brandOf(c.name) && brandOf(f.name) && brandOf(c.name) !== brandOf(f.name) && <p className="text-xs text-warning">Otra marca</p>}
        {owner && <p className="text-xs text-warning">Ya unido a otro de Colón: {owner}</p>}
      </div>
      <Button size="sm" color="primary" isDisabled={!!owner} onPress={onPick}>
        Es este
      </Button>
    </div>
  );
}

function ManualSearch({ c, fria, salesFria, owners, onPick }: { c: InventoryProduct; fria: InventoryProduct[]; salesFria: Sales; owners: Map<string, string>; onPick: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const found = useMemo(() => {
    const parts = normalize(text).split(/\s+/).filter(Boolean);
    if (!parts.length) return [];
    return fria.filter((f) => parts.every((w) => normalize(`${f.code} ${f.name}`).includes(w))).slice(0, 8);
  }, [text, fria]);
  if (!open)
    return (
      <Button size="sm" variant="flat" className="self-start" onPress={() => setOpen(true)}>
        Buscar a mano en La Fría
      </Button>
    );
  return (
    <div className="flex flex-col gap-2">
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Nombre o código en La Fría, por ejemplo: calculadora 12"
        className="rounded-xl bg-layer-3 px-3 py-2 text-sm outline-none"
      />
      {text && !found.length && <p className="text-sm text-foreground-500">Nada con esas palabras en La Fría.</p>}
      {found.map((f) => (
        <Twin key={f.code} f={f} c={c} sales={salesFria} owner={owners.get(f.code)} onPick={() => onPick(f.code)} />
      ))}
    </div>
  );
}

export default function RelationsPage() {
  const colon = useInventory("colon");
  const fria = useInventory("la-fria");
  const salesColon = useSales("colon").sales;
  const salesFria = useSales("la-fria").sales;
  const [data, setData] = useState<{ links: ProductLink[]; suggestions: LinkSuggestion[] } | null>(null);
  // Optimistic: a decision hides its card at once and is saved in the background, in batches, one request at a time.
  const [decided, setDecided] = useState<Map<string, string | null>>(new Map());
  const [saving, setSaving] = useState(0);
  const queue = useRef<Pair[]>([]);
  const flushing = useRef(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"review" | "cheaper" | "fix">("review");
  const [inactive, setInactive] = useState(false);
  const [otherBrand, setOtherBrand] = useState(false);
  const [important, setImportant] = useState(true);
  const [undoing, setUndoing] = useState(false);
  const [fixText, setFixText] = useState("");

  const load = useCallback(async () => {
    const res = await authFetch("/api/product-links");
    const body = await res.json().catch(() => null);
    if (body?.success) setData({ links: body.links, suggestions: body.suggestions ?? [] });
    else toast.error("No se pudieron cargar las relaciones");
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const colonList = colon.snapshot?.products;
  const friaList = fria.snapshot?.products;

  const view = useMemo(() => {
    if (!colonList || !friaList || !data || !salesColon) return null;
    const { links, suggestions } = data;
    const done = new Set([...links.map((l) => l.codes.colon).filter(Boolean), ...decided.keys()]);
    const friaByKey = group(friaList);
    const colonByKey = group(colonList);
    // A La Fría code already linked to another Colón product is never offered again: those go to manual review.
    const taken = new Set([...links.map((l) => l.codes["la-fria"]).filter(Boolean), ...decided.values()]);
    const pending = colonList.filter((p) => !done.has(p.code));
    // Safe to link alone: one product each side with that name and the same price.
    const auto = pending.filter((p) => {
      const key = pairKey(p.name);
      const f = friaByKey.get(key);
      return f?.length === 1 && colonByKey.get(key)?.length === 1 && f[0].price === p.price && !taken.has(f[0].code);
    });
    const autoCodes = new Set(auto.map((p) => p.code));
    const toReview = pending.filter((p) => !autoCodes.has(p.code));
    const active = toReview.filter((p) => isActive(p, salesColon[p.code]));
    const shown = (inactive ? toReview : active).sort(
      (a, b) => (salesColon[b.code]?.n ?? 0) - (salesColon[a.code]?.n ?? 0) || b.stock - a.stock || a.code.localeCompare(b.code),
    );
    const colonByCode = new Map(colonList.map((p) => [p.code, p]));
    const friaByCode = new Map(friaList.map((p) => [p.code, p]));
    const suggestionOf = new Map(suggestions.map((s) => [s.colon, s]));
    // Colón is never meant to be cheaper than La Fría: a linked pair like that is probably a wrong price.
    const cheaper = links
      .flatMap((l) => {
        const c = colonByCode.get(l.codes.colon ?? ""), f = friaByCode.get(l.codes["la-fria"] ?? "");
        return c && f && c.price < f.price ? [{ c, f }] : [];
      })
      .sort((a, b) => b.f.price - b.c.price - (a.f.price - a.c.price));
    // The AI's sure answers about products still pending (a twin that exists and is not already someone's).
    const sure = suggestions.filter((s) => s.conf === "alta" && s.fria && !done.has(s.colon) && !taken.has(s.fria) && colonByCode.has(s.colon) && friaByCode.has(s.fria));
    const owners = new Map<string, string>();
    const claim = (f: string | null | undefined, c: string | undefined) => f && c && owners.set(f, `${c} ${colonByCode.get(c)?.name ?? ""}`);
    links.forEach((l) => claim(l.codes["la-fria"], l.codes.colon ?? undefined));
    decided.forEach((f, c) => claim(f, c));
    const brands = indexByBrand(friaList);
    const missing = new Map(shown.flatMap((p) => {
      const m = missingBrand(p, brands);
      return m ? [[p.code, m] as const] : [];
    }));
    // What matters now: it sells and the AI proposes a La Fría product nobody holds yet. Already sorted by sales.
    const key = toReview.filter((p) => {
      const f = suggestionOf.get(p.code)?.fria;
      return (salesColon[p.code]?.n ?? 0) >= MIN_SALES && !!f && friaByCode.has(f) && !owners.has(f);
    });
    key.sort((a, b) => salesColon[b.code]!.n - salesColon[a.code]!.n);
    const sold = (list: InventoryProduct[]) => list.reduce((t, p) => t + (salesColon[p.code]?.n ?? 0), 0);
    // The newest decision is the last one stored.
    const newest = links.findLast((l) => l.codes.colon);
    const last = newest && {
      colon: newest.codes.colon!,
      text: `${colonByCode.get(newest.codes.colon!)?.name ?? newest.codes.colon} ↔ ${
        newest.codes["la-fria"] ? (friaByCode.get(newest.codes["la-fria"])?.name ?? newest.codes["la-fria"]) : "no existe en La Fría"
      }`,
    };
    return {
      colonList,
      linkOf: new Map(links.map((l) => [l.codes.colon, l.codes["la-fria"]])),
      last,
      key,
      covered: Math.round((100 * sold(colonList.filter((p) => done.has(p.code)))) / (sold(colonList) || 1)),
      missing,
      friaFree: indexForShortlist(friaList.filter((f) => !owners.has(f.code))),
      owners,
      done: links.filter((l) => l.codes.colon && l.codes["la-fria"]).length,
      none: links.filter((l) => l.codes.colon && l.codes["la-fria"] === null).length,
      auto: auto.map((p) => ({ colon: p.code, fria: friaByKey.get(pairKey(p.name))![0].code })),
      reviewCount: active.length,
      hidden: toReview.length - active.length,
      shown,
      friaList,
      friaByKey,
      friaByCode,
      suggestionOf,
      sure: sure.map((s) => ({ colon: s.colon, fria: s.fria })),
      suggested: suggestions.length,
      cheaper,
    };
  }, [colonList, friaList, data, salesColon, inactive, decided]);

  const post = (list: Pair[]) =>
    authFetch("/api/product-links", { method: "POST", body: JSON.stringify({ links: list.map((l) => ({ codes: { colon: l.colon, "la-fria": l.fria } })) }) })
      .then((res) => res.json().catch(() => null))
      .then((body) => {
        if (!body?.success) throw new Error(body?.message ?? "sin respuesta del servidor");
        return true;
      });
  const why = useRef("");
  const attempt = (list: Pair[]) =>
    post(list).catch((e: Error) => {
      why.current = e.message;
      return false;
    });

  const forget = (list: Pair[]) =>
    setDecided((m) => {
      const n = new Map(m);
      list.forEach((l) => n.delete(l.colon));
      return n;
    });

  const flush = async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      do {
        while (queue.current.length) {
          const batch = queue.current.splice(0);
          setSaving(batch.length);
          if (!(await attempt(batch))) {
            // One bad pair (already taken) must not sink the others: retry one by one, bring back only the failures.
            const failed: Pair[] = [];
            // Big batches (the approve-all buttons) are not retried one by one: that would be thousands of requests.
            if (batch.length > 20) failed.push(...batch);
            else for (const l of batch) if (!(await attempt([l]))) failed.push(l);
            if (failed.length) {
              forget(failed);
              toast.error(`${failed.length} no se pudieron guardar y volvieron a la lista: ${why.current}`);
            }
          }
          setSaving(queue.current.length);
          await load();
          forget(batch);
        }
      } while (queue.current.length);
    } finally {
      flushing.current = false;
      setSaving(0);
    }
  };

  const save = (list: Pair[]) => {
    setDecided((m) => new Map([...m, ...list.map((l) => [l.colon, l.fria] as const)]));
    queue.current.push(...list);
    setSaving(queue.current.length);
    flush();
  };

  const undo = async (code: string) => {
    setUndoing(true);
    try {
      const res = await authFetch("/api/product-links", { method: "DELETE", body: JSON.stringify({ colon: code }) });
      const body = await res.json().catch(() => null);
      if (!body?.success) toast.error(body?.message ?? "No se pudo deshacer");
      await load();
    } finally {
      setUndoing(false);
    }
  };

  /** Replaces whatever was decided about a Colón product (the server never moves a link by itself). */
  const relink = async (code: string, twin: string | null, decidedBefore: boolean) => {
    if (decidedBefore) await undo(code);
    save([{ colon: code, fria: twin }]);
  };

  const error = colon.error || fria.error;
  if (error) return <p className="p-6 text-danger">{error}</p>;
  if (!view) return <div className="flex justify-center p-10"><Spinner label="Cargando inventarios, ventas y relaciones…" /></div>;

  const q = normalize(query);
  const pool = otherBrand ? view.shown.filter((p) => view.missing.has(p.code)) : important ? view.key : view.shown;
  const rows = (q ? pool.filter((p) => normalize(`${p.code} ${p.name}`).includes(q)) : pool).slice(0, SHOWN);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-4">
        {saving > 0 && <p className="sticky top-0 z-10 self-end rounded-full bg-layer-3 px-3 py-1 text-xs text-foreground-500">Guardando {saving}…</p>}
        <header>
          <h1 className="text-xl font-semibold">Relaciones Colón ↔ La Fría</h1>
          <p className="text-sm text-foreground-500">
            Cada producto de Colón se une una sola vez con el mismo producto de La Fría. Después el chat y los pedidos ya no adivinan por nombre.
          </p>
        </header>

        <section className="rounded-2xl bg-layer-2 p-3">
          <p className="text-sm">
            <span className="text-2xl font-semibold">{view.covered}%</span> de las ventas de Colón ya están decididas · quedan {num(view.key.length)} productos que importan
          </p>
          <progress value={view.covered} max={100} aria-label="Ventas ya decididas" className="mt-2 h-2 w-full accent-primary" />
        </section>

        {view.last && (
          <div className="flex items-center gap-3 rounded-2xl bg-layer-2 p-3">
            <p className="min-w-0 flex-1 text-sm">
              <span className="text-foreground-500">Último guardado: </span>
              {view.last.text}
            </p>
            <Button size="sm" variant="flat" isLoading={undoing} isDisabled={saving > 0} onPress={() => undo(view.last!.colon)}>
              Deshacer
            </Button>
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["Unidos", view.done],
            ["Sin gemelo en La Fría", view.none],
            ["Seguros por aprobar", view.auto.length],
            ["Por revisar (activos)", view.reviewCount],
            ["Inactivos sin revisar", view.hidden],
            ["Colón más barato", view.cheaper.length],
          ].map(([label, n]) => (
            <div key={label} className="rounded-2xl bg-layer-2 p-3">
              <p className="text-2xl font-semibold">{num(n as number)}</p>
              <p className="text-xs text-foreground-500">{label}</p>
            </div>
          ))}
        </section>

        {view.auto.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-layer-2 p-3">
            <p className="flex-1 text-sm">
              {view.auto.length} productos tienen el mismo nombre y el mismo precio en las dos tiendas, y ninguno más se parece. Son seguros.
            </p>
            <Button color="primary" onPress={() => save(view.auto)}>
              Aprobar los {view.auto.length}
            </Button>
          </div>
        )}

        {view.sure.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-layer-2 p-3">
            <p className="flex-1 text-sm">
              La IA revisó {view.suggested} productos y está muy segura de {view.sure.length}. Conviene mirar unos cuantos antes de aprobarlos todos.
            </p>
            <Button color="primary" variant="flat" onPress={() => save(view.sure)}>
              Aprobar los {view.sure.length} de la IA
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={tab === "review" ? "solid" : "flat"} onPress={() => setTab("review")}>
            Por revisar
          </Button>
          <Button size="sm" variant={tab === "cheaper" ? "solid" : "flat"} onPress={() => setTab("cheaper")}>
            Colón más barato que La Fría
          </Button>
          <Button size="sm" variant={tab === "fix" ? "solid" : "flat"} onPress={() => setTab("fix")}>
            Buscar y corregir
          </Button>
        </div>

        {tab === "cheaper" && (
          <>
            <p className="text-sm text-foreground-500">
              Productos ya unidos que cuestan menos en Colón. Casi siempre es un precio mal puesto: se corrige en ADN (la diferencia es en pesos).
            </p>
            {view.cheaper.slice(0, 100).map(({ c, f }) => (
              <article key={c.code} className="rounded-2xl bg-layer-2 p-3 text-sm">
                <p className="font-medium">{c.name}</p>
                <p className="text-xs text-foreground-500">
                  Colón {c.code}: {num(c.price)} $ · La Fría {f.code} ({f.name}): {num(f.price)} $ ·{" "}
                  <span className="text-warning">{num(f.price - c.price)} $ menos</span>
                </p>
              </article>
            ))}
            {view.cheaper.length === 0 && <p className="text-sm text-foreground-500">Ninguno por ahora.</p>}
          </>
        )}

        {tab === "fix" && (
          <>
            <input
              value={fixText}
              onChange={(e) => setFixText(e.target.value)}
              placeholder="Nombre o código de cualquiera de las dos tiendas"
              className="rounded-xl bg-layer-2 px-3 py-2 text-sm outline-none"
            />
            {(() => {
              const words = normalize(fixText).split(/\s+/).filter(Boolean);
              if (!words.length) return <p className="text-sm text-foreground-500">Escribe el producto que quieres revisar, esté unido o no.</p>;
              const found = view.colonList.filter((p) => {
                const f = view.friaByCode.get(view.linkOf.get(p.code) ?? "");
                const hay = normalize(`${p.code} ${p.name} ${f?.code ?? ""} ${f?.name ?? ""}`);
                return words.every((w) => hay.includes(w));
              });
              if (!found.length) return <p className="text-sm text-foreground-500">Nada con esas palabras.</p>;
              return (
                <>
                  {found.slice(0, SHOWN).map((p) => {
                    const twinCode = view.linkOf.get(p.code);
                    const f = view.friaByCode.get(twinCode ?? "");
                    const decidedBefore = view.linkOf.has(p.code);
                    return (
                      <article key={p.code} className="flex flex-col gap-2 rounded-2xl bg-layer-2 p-3">
                        <div>
                          <p className="font-medium">{p.name}</p>
                          <p className="text-xs text-foreground-500">
                            Colón · {p.code} · {num(p.price)} $ · <Meta p={p} sales={salesColon} />
                          </p>
                        </div>
                        <p className="text-sm">
                          {f ? (
                            <>
                              Unido con <span className="font-medium">{f.name}</span> (La Fría {f.code} · {num(f.price)} $)
                            </>
                          ) : decidedBefore ? (
                            twinCode ? `Unido con el código ${twinCode}, que ya no está en La Fría` : "Marcado: no existe en La Fría"
                          ) : (
                            <span className="text-foreground-500">Sin decidir</span>
                          )}
                        </p>
                        <ManualSearch c={p} fria={view.friaList} salesFria={salesFria} owners={view.owners} onPick={(code) => relink(p.code, code, decidedBefore)} />
                        <div className="flex flex-wrap gap-2">
                          {decidedBefore && (
                            <Button size="sm" variant="flat" color="danger" isDisabled={undoing || saving > 0} onPress={() => undo(p.code)}>
                              {twinCode ? "Separar" : "Quitar la marca"}
                            </Button>
                          )}
                          {twinCode !== null && (
                            <Button size="sm" variant="flat" isDisabled={undoing || saving > 0} onPress={() => relink(p.code, null, decidedBefore)}>
                              No existe en La Fría
                            </Button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {found.length > SHOWN && <p className="text-center text-xs text-foreground-500">Hay {found.length}: escribe más para acotar.</p>}
                </>
              );
            })()}
          </>
        )}

        {tab === "review" && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={important}
                  onChange={(e) => {
                    setImportant(e.target.checked);
                    setOtherBrand(false);
                  }}
                />
                Lo que importa ({view.key.length})
              </label>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar en los que faltan por revisar"
                className="min-w-0 flex-1 rounded-xl bg-layer-2 px-3 py-2 text-sm outline-none"
              />
              <label className="flex items-center gap-2 text-sm text-foreground-500">
                <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />
                Incluir inactivos
              </label>
              <label className="flex items-center gap-2 text-sm text-foreground-500">
                <input type="checkbox" checked={otherBrand} onChange={(e) => {
                    setOtherBrand(e.target.checked);
                    setImportant(false);
                  }} />
                Probablemente no existen ({view.missing.size})
              </label>
            </div>
            <p className="text-xs text-foreground-500">
              Activo: tiene existencia, vendió en los últimos 6 meses o le entró mercancía en ese tiempo. Se ordenan por ventas.
            </p>

            {rows.map((p) => {
              const ai = view.suggestionOf.get(p.code);
              const aiTwin = ai?.fria ? view.friaByCode.get(ai.fria) : undefined;
              const options = candidatesOf(p, view.friaList, view.friaByKey).filter((f) => f.code !== aiTwin?.code);
              const shownCodes = new Set([aiTwin?.code, ...options.map((f) => f.code)]);
              const arrived = byArrival(p, view.friaFree).filter((f) => !shownCodes.has(f.code));
              return (
                <article key={p.code} className="flex flex-col gap-2 rounded-2xl bg-layer-2 p-3">
                  <div>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-foreground-500">
                      Colón · {p.code} · {num(p.price)} $ · <Meta p={p} sales={salesColon} />
                    </p>
                  </div>
                  {view.missing.has(p.code) && <p className="text-sm text-warning">Por la marca, La Fría no tiene {view.missing.get(p.code)}</p>}
                  {aiTwin && (
                    <Twin f={aiTwin} c={p} sales={salesFria} owner={view.owners.get(aiTwin.code)} tag={`Sugerido por la IA (${ai!.conf}): ${ai!.why}`} onPick={() => save([{ colon: p.code, fria: aiTwin.code }])} />
                  )}
                  {ai && !ai.fria && <p className="text-sm text-foreground-500">La IA no encontró gemelo en La Fría: {ai.why}</p>}
                  {options.map((f) => (
                    <Twin key={f.code} f={f} c={p} sales={salesFria} owner={view.owners.get(f.code)} onPick={() => save([{ colon: p.code, fria: f.code }])} />
                  ))}
                  {!aiTwin && options.length === 0 && arrived.length === 0 && !ai && <p className="text-sm text-foreground-500">No hay nada parecido por nombre.</p>}
                  {arrived.map((f) => (
                    <Twin key={f.code} f={f} c={p} sales={salesFria} tag="Podría ser (no es seguro): llegó por las mismas fechas" onPick={() => save([{ colon: p.code, fria: f.code }])} />
                  ))}
                  <ManualSearch c={p} fria={view.friaList} salesFria={salesFria} owners={view.owners} onPick={(code) => save([{ colon: p.code, fria: code }])} />
                  <Button size="sm" variant="flat" color={(ai && !ai.fria) || view.missing.has(p.code) ? "primary" : "default"} className="self-start" onPress={() => save([{ colon: p.code, fria: null }])}>
                    No existe en La Fría
                  </Button>
                </article>
              );
            })}
            {pool.length > SHOWN && <p className="text-center text-xs text-foreground-500">Se muestran {SHOWN}; al guardar salen los siguientes.</p>}
          </>
        )}
      </div>
    </div>
  );
}
