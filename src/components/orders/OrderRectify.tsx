"use client";

import ReceptionDiffs, { differences } from "@/components/orders/ReceptionDiffs";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { canonicalUnit, cleanName, countedUnits, expectedUnits, piecesPerUnit } from "@/utils/orders.utils";
import { isCounted, STAGE_TITLE, stageOf, storesOf, type Stage } from "@/utils/order-stage";
import { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button, Checkbox, Chip, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Tab, Tabs } from "@heroui/react";
import { IconDots } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const day = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const verified = (l: OrderLine, b: BusinessBranch) => l.verified?.[b] ?? !!l.checked;
const hasQty = (l: OrderLine, b: BusinessBranch) => (l.qty[b] ?? 0) > 0;
/** Units inside one order unit (a dozen is 12), or null when the order does not say. */
const factor = (l: OrderLine) => piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);

type View = "single" | "joint" | "tabs";
const VIEWS: { key: View; label: string }[] = [
  { key: "single", label: "Una tienda" },
  { key: "joint", label: "Las dos juntas" },
  { key: "tabs", label: "Por pestañas" },
];
const VIEW_KEY = "order_check_view";
const STAGE_COLOR: Record<Stage, "default" | "primary" | "secondary" | "success"> = { SENT: "default", ARRIVED: "primary", COUNTED: "secondary", REVIEWED: "success", LOADED: "default" };

type Photos = Record<string, Record<string, string>>;

/** The amount that is right once the admin checked it: what she wrote, else what they counted, else what we ordered. */
const gotUnits = (l: OrderLine, b: BusinessBranch) => (l.received?.[b] !== undefined ? expectedUnits(l, b, true) : (countedUnits(l, b) ?? expectedUnits(l, b, false)));
/** A product that deserves her eyes: the count differs, a recount was asked, or there is a note. */
const isProblem = (l: OrderLine, b: BusinessBranch) => countedUnits(l, b) !== expectedUnits(l, b, false) || !!l.recount?.[b] || !!l.receipt_note;

/** One product in one store: tick when checked, what we ordered, what they counted and the right amount. */
function StoreRow({ line: l, branch: b, photo, locked, reviewer }: { line: OrderLine; branch: BusinessBranch; photo?: string; locked: boolean; reviewer?: string }) {
  const store = useOrderStore.getState();
  const [noteOpen, setNoteOpen] = useState(!!l.receipt_note);
  const ordered = expectedUnits(l, b, false);
  const counted = countedUnits(l, b);
  const waiting = !!l.recount?.[b];
  const f = factor(l);
  const got = gotUnits(l, b);
  const off = counted !== null && counted !== ordered;
  const patch = (change: Partial<OrderLine>) => store.patchLine(l.id, change);
  const review = (value: boolean, extra: Partial<OrderLine> = {}) => patch({ ...extra, verified: { ...l.verified, [b]: value } });
  const tick = (v: boolean) => review(v, v && l.received?.[b] === undefined && got !== null ? { received: { ...l.received, [b]: f ? got / f : got } } : {});
  // Her box is in single units; the order keeps it in its own unit (dozens...).
  const setFinal = (value: string) => {
    const n = Number(value.replace(",", "."));
    const units = Number.isFinite(n) && n >= 0 ? n : 0;
    review(true, { received: { ...l.received, [b]: f ? units / f : units } });
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-3">
      <div>
        <p className="text-sm leading-snug">{cleanName(l.description) || "Sin descripción"}</p>
        <p className="text-xs text-soft-light">
          Código {l.links[b]?.code ?? "—"}
          {l.price ? ` · se vende a $${money.format(l.price)}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Checkbox isSelected={verified(l, b)} onValueChange={tick} isDisabled={locked} size="sm" className="m-0">
          Revisado
        </Checkbox>
        <p className="text-xs text-soft-light">
          Pedimos <b className="text-sm text-light">{ordered ?? "?"}</b>
        </p>
        <p className="text-xs text-soft-light">
          Contaron <b className={`text-sm ${waiting || off ? "text-warning" : counted === null ? "text-soft-light" : "text-success"}`}>{waiting ? "de nuevo" : counted ?? "—"}</b>
        </p>
        <Input
          size="sm"
          type="number"
          min={0}
          label="Cantidad correcta"
          labelPlacement="outside-left"
          className="w-52"
          classNames={{ label: "text-xs text-soft-light", input: "text-center" }}
          color={got !== null && got !== ordered ? "warning" : "default"}
          value={String(got ?? "")}
          onValueChange={setFinal}
          isDisabled={locked}
        />
        {photo && (
          <a href={photo} target="_blank" rel="noreferrer" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="Foto de la muestra" className="size-10 rounded-lg object-cover" />
          </a>
        )}
        {!locked && (
          <Dropdown>
            <DropdownTrigger>
              <Button isIconOnly size="sm" variant="light" aria-label="Más opciones del producto" className="ml-auto">
                <IconDots size={18} />
              </Button>
            </DropdownTrigger>
            <DropdownMenu
              aria-label="Opciones del producto"
              onAction={(key) => {
                if (key === "recount") patch({ recount: { ...l.recount, [b]: !waiting } });
                if (key === "note") setNoteOpen(true);
              }}
            >
              <DropdownItem key="recount">{waiting ? "Cancelar «contar de nuevo»" : "Pedir que cuenten de nuevo"}</DropdownItem>
              <DropdownItem key="note">Agregar una nota</DropdownItem>
            </DropdownMenu>
          </Dropdown>
        )}
      </div>
      {waiting && <p className="text-xs text-warning">Le pedimos a {reviewer ?? "la tienda"} que cuente este producto de nuevo.</p>}
      {f && f > 1 && got !== null && <p className="text-xs text-soft-light">{got} unidades son {got / f} {l.unit}.</p>}
      {noteOpen && <Input size="sm" aria-label="Nota" placeholder="Llegó roto, cambió la referencia…" value={l.receipt_note ?? ""} onValueChange={(receipt_note) => patch({ receipt_note })} isDisabled={locked} />}
    </div>
  );
}

/** A product that matches, folded to a tile: photo, name, amount and its tick. */
function Tile({ line: l, branch: b, photo }: { line: OrderLine; branch: BusinessBranch; photo?: string }) {
  const tick = (v: boolean) => {
    const f = factor(l);
    const got = gotUnits(l, b);
    useOrderStore.getState().patchLine(l.id, { verified: { ...l.verified, [b]: v }, ...(v && l.received?.[b] === undefined && got !== null ? { received: { ...l.received, [b]: f ? got / f : got } } : {}) });
  };
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-layer-3 p-2">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="size-12 shrink-0 rounded-lg bg-light/5" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{cleanName(l.description) || "Sin descripción"}</span>
        <span className="text-xs text-soft-light">{l.links[b]?.code ?? "—"} · {gotUnits(l, b)} unidades</span>
      </span>
      <Checkbox isSelected={verified(l, b)} onValueChange={tick} size="sm" aria-label="Revisado" className="m-0" />
    </label>
  );
}

/** The list she types into ADN: code, name and the right amount. */
function loadText(order: PurchaseOrder, b: BusinessBranch) {
  return order.lines
    .filter((l) => hasQty(l, b))
    .map((l) => `${l.links[b]?.code ?? ""}\t${cleanName(l.description)}\t${gotUnits(l, b)}`)
    .join("\n");
}

/** One store's part of the order, with what it needs at its stage. */
function StoreSection({ order, branch: b, photos }: { order: PurchaseOrder; branch: BusinessBranch; photos: Photos }) {
  const store = useOrderStore.getState();
  const stage = stageOf(order, b);
  const mine = order.lines.filter((l) => hasQty(l, b));
  const counted = mine.filter((l) => isCounted(l, b)).length;
  const rec = order.reception?.[b];
  const reviewer = (order.rectified_by ?? "").trim();
  const reviewed = mine.filter((l) => verified(l, b)).length;
  const problems = mine.filter((l) => isProblem(l, b));
  const fine = mine.filter((l) => !isProblem(l, b));
  const diffs = differences(order, b).rows.length;
  const now = () => new Date().toISOString();
  const stamp = (by: string) => ({ at: now(), by });

  const markAll = () => {
    for (const l of fine) {
      if (verified(l, b)) continue;
      const f = factor(l);
      const got = gotUnits(l, b);
      store.patchLine(l.id, { verified: { ...l.verified, [b]: true }, ...(l.received?.[b] === undefined && got !== null ? { received: { ...l.received, [b]: f ? got / f : got } } : {}) });
    }
  };
  const undo = () => {
    if (stage === "LOADED") store.patchOrder({ adn_done: { ...order.adn_done, [b]: undefined } as never }, true);
    else if (stage === "REVIEWED") store.patchOrder({ reviewed: { ...order.reviewed, [b]: undefined } as never }, true);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Código\tDescripción\tCantidad\n${loadText(order, b)}`);
      toast.success("Lista copiada");
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-layer-2 p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-base font-medium">{BUSINESS_BRANCH_MAP[b].title}</h3>
        <Chip size="sm" variant="flat" color={STAGE_COLOR[stage]}>{STAGE_TITLE[stage]}</Chip>
        {(stage === "REVIEWED" || stage === "LOADED") && (
          <Dropdown>
            <DropdownTrigger>
              <Button isIconOnly size="sm" variant="light" aria-label={`Más opciones de ${BUSINESS_BRANCH_MAP[b].title}`} className="ml-auto">
                <IconDots size={18} />
              </Button>
            </DropdownTrigger>
            <DropdownMenu aria-label="Opciones de la tienda" onAction={undo}>
              <DropdownItem key="undo">{stage === "LOADED" ? "Volver a «Rectificado»" : "Volver a revisar"}</DropdownItem>
            </DropdownMenu>
          </Dropdown>
        )}
      </div>

      {stage === "SENT" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-soft-light">Esperando la mercancía. El empleado avisa cuando llegue.</p>
          <Button size="sm" variant="flat" className="ml-auto" onPress={() => store.patchOrder({ arrival: { ...order.arrival, [b]: stamp("Administración") } }, true)}>
            Ya llegó (avisar yo)
          </Button>
        </div>
      )}

      {stage === "ARRIVED" && (
        <p className="text-sm text-soft-light">
          {order.arrival?.[b] ? `Llegó el ${day(order.arrival[b]!.at)}. ` : ""}
          {rec ? `${rec.by} está contando: ${counted} de ${mine.length} productos.` : "Nadie ha empezado a contar todavía."}
        </p>
      )}

      {stage === "COUNTED" && (
        <>
          <p className="text-sm text-soft-light">
            {rec?.by} contó el {day(rec?.at)}. Revisaste {reviewed} de {mine.length}.
          </p>
          {problems.length > 0 ? (
            <>
              <p className="text-sm text-warning">{problems.length} {problems.length === 1 ? "producto necesita" : "productos necesitan"} que lo mires</p>
              {problems.map((l) => (
                <StoreRow key={l.id} line={l} branch={b} photo={photos[l.id]?.[b]} locked={false} reviewer={rec?.by} />
              ))}
            </>
          ) : (
            <p className="text-sm text-success">Todo lo contado coincide con lo pedido.</p>
          )}
          {fine.length > 0 && (
            <details className="rounded-xl bg-light/5 p-2">
              <summary className="cursor-pointer text-sm">{fine.length} {fine.length === 1 ? "coincide" : "coinciden"} con lo pedido · ver</summary>
              <div className="mt-2 flex flex-col gap-2">
                <Button size="sm" variant="flat" className="self-start" onPress={markAll}>Marcar todos como revisados</Button>
                <div className="grid gap-2 sm:grid-cols-2">
                  {fine.map((l) => (
                    <Tile key={l.id} line={l} branch={b} photo={photos[l.id]?.[b]} />
                  ))}
                </div>
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Input size="sm" className="min-w-48 flex-1" label="Tu nombre (quien revisa)" value={order.rectified_by ?? ""} onValueChange={(rectified_by) => store.patchOrder({ rectified_by })} />
            <Button size="sm" color="success" isDisabled={reviewed < mine.length || !reviewer} onPress={() => store.patchOrder({ reviewed: { ...order.reviewed, [b]: stamp(reviewer) } }, true)}>
              Terminar revisión de {BUSINESS_BRANCH_MAP[b].title}
            </Button>
          </div>
        </>
      )}

      {stage === "REVIEWED" && (
        <>
          <p className="text-sm text-soft-light">
            Revisado por {order.reviewed?.[b]?.by} el {day(order.reviewed?.[b]?.at)}
            {diffs ? ` · ${diffs} ${diffs === 1 ? "producto con diferencia" : "productos con diferencia"}` : " · todo llegó bien"}. Estas son las cantidades para cargar en ADN:
          </p>
          <div className="flex flex-col divide-y divide-light/10 rounded-xl bg-layer-3 px-3">
            {mine.map((l) => (
              <p key={l.id} className="flex items-baseline gap-3 py-2 text-sm">
                <span className="w-16 shrink-0 text-xs text-soft-light">{l.links[b]?.code ?? "—"}</span>
                <span className="min-w-0 flex-1 truncate">{cleanName(l.description)}</span>
                <b>{gotUnits(l, b)}</b>
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="flat" onPress={copy}>Copiar lista</Button>
            <Button size="sm" color="success" className="ml-auto" onPress={() => store.patchOrder({ adn_done: { ...order.adn_done, [b]: stamp(reviewer || order.reviewed?.[b]?.by || "Administración") } }, true)}>
              Marcar como cargado en ADN
            </Button>
          </div>
        </>
      )}

      {stage === "LOADED" && (
        <p className="text-sm text-soft-light">
          Revisado por {order.reviewed?.[b]?.by ?? "—"}. Cargado en ADN el {day(order.adn_done?.[b]?.at)}
          {order.adn_loaded?.[b] ? ` (nota ${order.adn_loaded[b]!.note})` : ""}.{diffs ? ` ${diffs} ${diffs === 1 ? "producto tuvo diferencia" : "productos tuvieron diferencia"}.` : ""}
        </p>
      )}

      {(stage === "REVIEWED" || stage === "LOADED") && diffs > 0 && (
        <details className="rounded-xl bg-light/5 p-2 text-xs text-soft-light">
          <summary className="cursor-pointer text-warning">Ver diferencias</summary>
          <div className="mt-2">
            <ReceptionDiffs order={order} only={b} />
          </div>
        </details>
      )}
    </section>
  );
}

/**
 * The stores of an order, each at its own stage (en camino, en el depósito, contado, rectificado, cargado en ADN):
 * a store never waits for the other. Written for someone who is not technical: single units and plain words.
 * With two stores she chooses how to see them: only the one she is in, both one after the other, or one tab each.
 */
export default function OrderRectify({ order }: { order: PurchaseOrder }) {
  const current = useParams().branch as BusinessBranch;
  const stores = storesOf(order.lines);
  const [view, setViewState] = useState<View>("joint");
  const [tab, setTab] = useState<BusinessBranch>(stores.includes(current) ? current : (stores[0] ?? current));
  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "single" || saved === "joint" || saved === "tabs") setViewState(saved);
  }, []);
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };

  // Links to the employees' photos (they stand in for the physical sample).
  const [photos, setPhotos] = useState<Photos>({});
  const photoKey = order.lines.map((l) => Object.values(l.photo ?? {}).join()).join("|");
  useEffect(() => {
    if (!photoKey.replace(/\|/g, "")) return;
    authFetch(`/api/orders/${order.id}/photos`).then((r) => r.json()).then((d) => d.success && setPhotos(d.photos)).catch(() => {});
  }, [order.id, photoKey]);

  // The warehouse works meanwhile (arrivals, counts, photos): pick it up every 15 s.
  useEffect(() => {
    const t = setInterval(() => useOrderStore.getState().refresh(), 15000);
    return () => clearInterval(t);
  }, []);

  const shown: BusinessBranch[] = view === "single" ? [stores.includes(current) ? current : stores[0]] : view === "tabs" ? [tab] : stores;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto max-sm:flex-none max-sm:overflow-visible">
      {stores.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          <Tabs selectedKey={view} onSelectionChange={(k) => setView(k as View)} size="sm" variant="solid" aria-label="Cómo ver el pedido">
            {VIEWS.map((v) => (
              <Tab key={v.key} title={v.label} />
            ))}
          </Tabs>
          {view === "tabs" && (
            <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as BusinessBranch)} size="sm" variant="underlined" aria-label="Tienda">
              {stores.map((b) => (
                <Tab key={b} title={`${BUSINESS_BRANCH_MAP[b].title} · ${STAGE_TITLE[stageOf(order, b)]}`} />
              ))}
            </Tabs>
          )}
        </div>
      )}
      {shown.map((b) => (
        <StoreSection key={b} order={order} branch={b} photos={photos} />
      ))}
    </div>
  );
}
