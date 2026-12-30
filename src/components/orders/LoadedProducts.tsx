"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import LineData from "@/components/orders/LineData";
import NameSync from "@/components/orders/NameSync";
import { SHEET } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import useProductLinks, { forgetLinks } from "@/hooks/useProductLinks";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { filterInventory, InventoryProduct } from "@/utils/inventory.utils";
import { isDecided, linkedTo } from "@/utils/link-index";
import { buildNameIndex, cleanName, expectedUnits, normalizeName, twinOf } from "@/utils/orders.utils";
import { OrderLine } from "@/validations/purchase-order.validations";
import { Button, Input, Modal, ModalContent, Tooltip } from "@heroui/react";
import { IconSearch } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
// On a computer each product is one row under these titles; on a phone it stacks.
const ROW = "lg:grid lg:grid-cols-[minmax(0,1fr)_5rem_24rem_18rem] lg:items-center lg:gap-4";

/** Picks which product of the other store this one is. Mounted only while open. */
export function LinkSheet({ name, detail, price, branch, products, current, onPick, onRemove, onClose, onCreate }: { /** It is not in that store: make it there. */ onCreate?: () => void; name: string; /** What she is comparing against: the line in this store. */ detail: string; /** Sale price to compare with: the closest ones come first. */ price: number | null; branch: BusinessBranch; products: InventoryProduct[]; current: string | null; onPick: (code: string) => void; onRemove: () => void; onClose: () => void }) {
  const [search, setSearch] = useState(() => cleanName(name).split(/\s+/)[0] ?? "");
  const found = search.trim() ? filterInventory(products, { search, category: "", maxStock: null }) : [];
  const results = (price ? [...found].sort((x, y) => Math.abs(x.price - price) - Math.abs(y.price - price)) : found).slice(0, 20);
  return (
    <Modal isOpen onClose={onClose} {...SHEET} backdrop="opaque" classNames={{ ...SHEET.classNames, base: `${SHEET.classNames.base} sm:max-w-2xl` }}>
      <ModalContent className="gap-3 p-4">
        <div className="pr-8">
          <p className="text-base">{cleanName(name)}</p>
          <p className="my-1 w-fit rounded-md bg-light/10 px-2 py-0.5 text-sm tabular-nums">{detail}</p>
          <p className="text-xs text-soft-light">¿Cuál es en {BUSINESS_BRANCH_MAP[branch].title}?</p>
        </div>
        <Input placeholder="Buscar por nombre o código" value={search} onValueChange={setSearch} isClearable classNames={{ inputWrapper: FIELD, input: "text-base" }} />
        <div className="flex max-h-[40dvh] sm:max-h-[60dvh] flex-col gap-1 overflow-y-auto">
          {results.map((p) => (
            <button key={p.code} type="button" className={`rounded-xl px-3 py-2 text-left text-sm ${p.code === current ? "bg-success/15" : "bg-light/5"}`} onClick={() => onPick(p.code)}>
              <span className="block">{p.name}</span>
              <span className="text-xs text-soft-light">{p.code} · venta ${money.format(p.price)} · existencia {p.stock}</span>
            </button>
          ))}
          {!products.length && <p className="text-xs text-soft-light">Cargando productos…</p>}
          {!!search.trim() && !!products.length && !results.length && <p className="text-xs text-soft-light">Sin resultados</p>}
        </div>
        {onCreate && <Button variant="flat" className="shrink-0" onPress={onCreate}>No está: crear en {BUSINESS_BRANCH_MAP[branch].title}</Button>}
        {current && <Button variant="light" onPress={onRemove}>Quitar la relación</Button>}
      </ModalContent>
    </Modal>
  );
}

/** A reviewed store's products: searchable, with the code each one went into and which it is in the other store. */
export default function LoadedProducts({ lines, branch: b, gotUnits, locked, pendingData }: { lines: OrderLine[]; branch: BusinessBranch; /** Units that arrived of a line. */ gotUnits: (l: OrderLine, b: BusinessBranch) => number | null; locked: boolean; pendingData: number }) {
  const other = BUSINESS_BRANCHES.find((x) => x !== b)!;
  const title = BUSINESS_BRANCH_MAP[other].title;
  const own = useInventory(b);
  const their = useInventory(other);
  const mine = own.snapshot?.products;
  const theirs = their.snapshot?.products;
  const links = useProductLinks();
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [open, setOpen] = useState<OrderLine | null>(null);
  // What she decided just now, over what was loaded.
  const [decided, setDecided] = useState<Record<string, string | undefined | false>>({});

  const names = useMemo(() => ({ own: buildNameIndex(mine ?? []), there: buildNameIndex(theirs ?? []), byCode: new Map((theirs ?? []).map((p) => [p.code, p])) }), [mine, theirs]);
  /** The other store's code; null = she said it is not sold there; undefined = nobody said. */
  const twinCode = (l: OrderLine) => {
    const code = l.links[b]?.code;
    if (!code || !links) return undefined;
    if (code in decided) return decided[code] || undefined;
    return linkedTo(links, b, code, other);
  };
  const sameName = (l: OrderLine) => {
    const own = l.links[b];
    if (!own || !links) return null;
    const t = twinOf(own, names.own, names.there);
    return t && !isDecided(links, other, t.code) ? t : null;
  };

  // An order only carries a sale price when she set or changed one: the rest is what ADN sells it at.
  const adn = useMemo(() => new Map((mine ?? []).map((p) => [p.code, p])), [mine]);
  const priceOf = (l: OrderLine) => l.price || adn.get(l.links[b]?.code ?? "")?.price || null;
  const nameOf = (l: OrderLine) => adn.get(l.links[b]?.code ?? "")?.name ?? l.links[b]?.name;

  const missing = lines.filter((l) => l.links[b] && twinCode(l) === undefined);
  const q = normalizeName(search);
  const shown = lines.filter((l) => (!onlyMissing || missing.includes(l)) && (!q || q.split(" ").every((w) => normalizeName(`${l.links[b]?.code ?? ""} ${twinCode(l) ?? ""} ${l.links[b]?.name ?? ""} ${l.description}`).includes(w))));

  const send = async (method: "POST" | "DELETE", body: unknown) => {
    const d = await authFetch("/api/product-links", { method, body: JSON.stringify(body) }).then((r) => r.json());
    if (!d.success) throw new Error(d.message);
  };
  const save = async (l: OrderLine, to: string | null) => {
    const code = l.links[b]!.code;
    const before = twinCode(l);
    setOpen(null);
    try {
      // Changing a relation: the old one goes first, a product has one code per store.
      if (before && before !== to) await send("DELETE", { [b]: code });
      if (to) await send("POST", { links: [{ codes: { [b]: code, [other]: to } }] });
      forgetLinks();
      setDecided((v) => ({ ...v, [code]: to ?? false }));
      toast.success(to ? "Relación guardada" : "Relación quitada");
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "No se pudo guardar");
    }
  };

  const copyOther = async () => {
    const rows = lines.flatMap((l) => {
      const code = twinCode(l);
      return code ? [`${code}\t${cleanName(names.byCode.get(code)?.name ?? l.description)}\t${gotUnits(l, b)}`] : [];
    });
    try {
      await navigator.clipboard.writeText(`Código\tDescripción\tCantidad\n${rows.join("\n")}`);
      const out = lines.length - rows.length;
      toast.success(`Copiados ${rows.length}${out ? ` · ${out} sin relación no van` : ""}`);
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  const relation = (l: OrderLine) => {
    if (!l.links[b]) return <p className="text-xs text-soft-light">Falta el código</p>;
    if (!links) return <p className="text-xs text-soft-light">…</p>;
    const code = twinCode(l);
    // The name is what tells one product from another; the code alone says nothing.
    const card = (p: InventoryProduct | undefined, fallback: string) => (
      <>
        <span className="block leading-snug">{p?.name ?? fallback}</span>
        {p && <span className="block text-xs text-soft-light">{p.code} · venta ${money.format(p.price)} · existencia {p.stock}</span>}
      </>
    );
    if (code !== undefined) {
      return (
        <div className="flex flex-col gap-1">
        <div className={`flex items-center gap-2 rounded-xl px-3 py-1.5 ${code ? "bg-success/10" : "bg-light/5"}`}>
          <div className="min-w-0 flex-1">{code ? card(names.byCode.get(code), code) : `No se vende en ${title}`}</div>
          <button type="button" className="shrink-0 select-none text-xs text-soft-light underline" onClick={() => setOpen(l)}>Cambiar</button>
        </div>
        {code && <NameSync line={l} branch={b} twin={code} onChanged={() => { void own.refresh(); void their.refresh(); }} />}
        </div>
      );
    }
    const guess = sameName(l);
    if (!guess) {
      return <Button size="sm" variant="flat" className="w-full" onPress={() => setOpen(l)}>Relacionar a mano</Button>;
    }
    return (
      <div className="flex flex-col gap-1.5 rounded-xl bg-warning/10 p-2">
        <p className="text-xs text-warning">¿Es este?</p>
        <div className="px-1">{card(guess, guess.code)}</div>
        <div className="flex gap-1.5">
          <Button size="sm" variant="flat" color="warning" className="flex-1" onPress={() => save(l, guess.code)}>Sí, es este</Button>
          <Button size="sm" variant="flat" className="flex-1" onPress={() => setOpen(l)}>Buscar otro</Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Input size="sm" aria-label="Buscar en los productos" placeholder="Buscar por nombre o código" value={search} onValueChange={setSearch} isClearable startContent={<IconSearch size={16} className="shrink-0 opacity-60" />} className="min-w-52 flex-1" classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }} />
        {(missing.length > 0 || onlyMissing) && (
          <Button size="sm" variant="flat" color={onlyMissing ? "warning" : "default"} aria-pressed={onlyMissing} onPress={() => setOnlyMissing(!onlyMissing)}>
            {onlyMissing ? "Ver todos" : `Sin relación en ${title} (${missing.length})`}
          </Button>
        )}
        <Button size="sm" variant="flat" isDisabled={!links} onPress={copyOther}>Copiar para {title}</Button>
      </div>
      <div className="flex items-baseline justify-between gap-2 px-1">
        <p className="text-xs text-soft-light">Productos ({shown.length === lines.length ? lines.length : `${shown.length} de ${lines.length}`})</p>
        {pendingData > 0 && <p className="text-xs text-warning">{pendingData === 1 ? "Falta 1 dato" : `Faltan ${pendingData} datos`}</p>}
      </div>
      <div className="flex shrink-0 flex-col divide-y divide-light/10 rounded-xl bg-layer-3 px-3">
        <div className={`hidden py-2 text-xs text-soft-light ${ROW}`}>
          <span><span className="inline-block w-8">#</span>Producto</span>
          <span className="text-right">Llegó</span>
          <span className="grid grid-cols-3 gap-1.5 text-center"><span>Código {BUSINESS_BRANCH_MAP[b].title}</span><span>Costo</span><span>Venta</span></span>
          <span>En {title}</span>
        </div>
        {shown.map((l) => {
          const got = gotUnits(l, b);
          const ordered = expectedUnits(l, b, false);
          return (
            <div key={l.id} className={`flex flex-col gap-1.5 py-2 text-sm ${ROW}`}>
              <div className="flex items-baseline gap-2 lg:contents">
                <div className="flex min-w-0 flex-1 items-baseline">
                  {/* Its place in the order: the same number while searching, to find it on the paper. */}
                  <span className="w-8 shrink-0 text-xs tabular-nums text-soft-light">{lines.indexOf(l) + 1}</span>
                  <div className="min-w-0 flex-1">
                  <p className="truncate">{cleanName(l.description)}</p>
                  {locked && l.links[b] && <p className="truncate text-xs text-soft-light lg:hidden">{nameOf(l)}</p>}
                  {l.receipt_note && <p className="text-xs text-warning">{l.receipt_note}</p>}
                  </div>
                </div>
                {/* Only what did not arrive as ordered says so. */}
                <p className="shrink-0 text-right">
                  {got !== ordered && <span className="mr-2 text-xs text-soft-light">Pedimos {ordered ?? "?"}</span>}
                  <b className={got !== ordered ? "text-warning" : ""}>{got}</b>
                </p>
              </div>
              {/* Once in ADN the data is history: plain text, to select and copy. The relation can always be made. */}
              {locked ? (
                <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
                  <span><span className="text-xs text-soft-light lg:hidden">Código </span>{l.links[b] ? <Tooltip content={nameOf(l)}><span className="underline decoration-dotted decoration-soft-light underline-offset-4">{l.links[b]!.code}</span></Tooltip> : "—"}{l.is_new?.[b] && l.links[b] && <span className="ml-1.5 rounded-md bg-success/15 px-1.5 py-0.5 text-xs text-success">Nuevo</span>}</span>
                  <span><span className="text-xs text-soft-light lg:hidden">Costo </span>{l.cost == null ? "—" : `$${money.format(l.cost)}`}</span>
                  <span><span className="text-xs text-soft-light lg:hidden">Venta </span>{priceOf(l) ? `$${money.format(priceOf(l)!)}` : "—"}</span>
                </div>
              ) : (
                <LineData line={l} branch={b} noSync />
              )}
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-xs text-soft-light lg:hidden">{title}:</span>
                <div className="min-w-0 flex-1">{relation(l)}</div>
              </div>
            </div>
          );
        })}
        {!shown.length && <p className="py-3 text-center text-xs text-soft-light">Ningún producto coincide</p>}
      </div>
      {open?.links[b] && (
        <LinkSheet name={open.description} detail={[open.links[b]!.code, nameOf(open), open.cost == null ? "" : `costo $${money.format(open.cost)}`, priceOf(open) ? `venta $${money.format(priceOf(open)!)}` : "", `llegó ${gotUnits(open, b)}`].filter(Boolean).join(" · ")} price={priceOf(open)} branch={other} products={theirs ?? []} current={twinCode(open) || null} onPick={(to) => save(open, to)} onRemove={() => save(open, null)} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
