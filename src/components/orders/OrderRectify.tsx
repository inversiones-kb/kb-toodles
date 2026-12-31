"use client";

import LinkOneByOne from "@/components/orders/LinkOneByOne";
import { asks } from "@/lib/give-product";
import LineName from "@/components/orders/LineName";
import { OrderLabelsButton } from "@/components/orders/OrderLabels";
import AdnNotes from "@/components/orders/AdnNotes";
import FoundProducts, { AddProduct } from "@/components/orders/FoundProducts";
import InvoiceDraft, { costOf } from "@/components/orders/InvoiceDraft";
import InvoiceScan from "@/components/orders/InvoiceScan";
import LineData, { missingData } from "@/components/orders/LineData";
import ProductOptions from "@/components/orders/ProductOptions";
import { invoicePlace } from "@/utils/invoice-place";
import { learnFromInvoice } from "@/lib/learn-invoice";
import LoadedProducts from "@/components/orders/LoadedProducts";
import useReceptionSignal from "@/hooks/useReceptionSignal";
import Photo from "@/components/reception/Photo";
import { authFetch } from "@/lib/auth-fetch";
import { SHEET } from "@/components/reception/sheet";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BusinessBranch, BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { LineArrival } from "@/lib/order-receipts";
import { pendingInAdn } from "@/utils/order-arrivals";
import { canonicalUnit, cleanName, countedUnits, expectedUnits, piecesPerUnit } from "@/utils/orders.utils";
import { linePieces, sayQty } from "@/utils/invoice-match";
import { settleMix } from "@/utils/split-line";
import { SplitSheet } from "@/components/orders/SplitSheets";
import { isCounted, STAGE_TITLE, sampleState, stageOf, storesOf, wantsPhoto, type Stage } from "@/utils/order-stage";
import { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";
import { AccordionItem, Accordion, Badge, Button, Chip, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Modal, ModalContent, Tab, Tabs } from "@heroui/react";
import { IconCamera, IconCameraOff, IconCheck, IconChevronDown, IconChevronUp, IconDots, IconEye, IconEyeOff, IconLock, IconNote, IconRefresh, IconRefreshOff, IconUser, IconX } from "@tabler/icons-react";
import { motion, useReducedMotion } from "framer-motion";
import { useParams } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const day = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const verified = (l: OrderLine, b: BusinessBranch) => l.verified?.[b] ?? !!l.checked;
const hasQty = (l: OrderLine, b: BusinessBranch) => (l.qty[b] ?? 0) > 0;
/** Units inside one order unit (a dozen is 12), or null when the order does not say. */
const factor = (l: OrderLine) => piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);

const STAGE_COLOR: Record<Stage, "default" | "primary" | "secondary" | "success"> = { SENT: "default", ARRIVED: "primary", COUNTED: "secondary", REVIEWED: "success", LOADED: "default" };

type Photos = Record<string, Record<string, string>>;

/** The amount that is right once the admin checked it: what she wrote, else what they counted, else what we ordered. */
/** Asked of the store and never counted yet: a product the invoice added after the count. */
const firstCount = (l: OrderLine, b: BusinessBranch) => !!l.recount?.[b] && l.counted?.[b] === undefined;
// Nothing is shown as arrived before someone counted it.
const gotUnits = (l: OrderLine, b: BusinessBranch) => (l.received?.[b] !== undefined ? expectedUnits(l, b, true) : firstCount(l, b) || uncountedMix(l, b) ? null : (countedUnits(l, b) ?? expectedUnits(l, b, false)));
/** Surtido and not counted yet. */
const uncountedMix = (l: OrderLine, b: BusinessBranch) => !!l.split?.mix && l.counted?.[b] === undefined;
/** The photo she asked to repeat is here and she has not checked the product since. */
const newPhoto = (l: OrderLine, b: BusinessBranch) => l.rephoto?.[b] !== undefined && !wantsPhoto(l, b) && !l.verified?.[b];
/** A product that deserves her eyes: the count differs, or a count or photo is on its way. A note or a sample does not move it. */
const isProblem = (l: OrderLine, b: BusinessBranch) => countedUnits(l, b) !== expectedUnits(l, b, false) || l.ordered?.[b] === 0 || !!l.recount?.[b] || wantsPhoto(l, b) || newPhoto(l, b);

/** What the admin can ask the store about one product. */
function LineMenu({ line: l, branch: b, onNote }: { line: OrderLine; branch: BusinessBranch; onNote?: () => void }) {
  const waiting = !!l.recount?.[b];
  const photoAsked = wantsPhoto(l, b);
  const aside = !!l.set_aside?.[b];
  const patch = (change: Partial<OrderLine>) => useOrderStore.getState().patchLine(l.id, change);
  const items = [
    ...(firstCount(l, b) ? [] : [{ key: "recount", icon: waiting ? IconRefreshOff : IconRefresh, title: waiting ? "No contar de nuevo" : "Contar de nuevo" }]),
    { key: "photo", icon: photoAsked ? IconCameraOff : IconCamera, title: photoAsked ? "No repetir foto" : "Repetir foto" },
    { key: "aside", icon: aside ? IconEyeOff : IconEye, title: aside ? "No ver la muestra" : "Ver la muestra" },
    ...(onNote ? [{ key: "note", icon: IconNote, title: "Agregar nota" }] : []),
  ];
  return (
    <Dropdown placement="bottom-end">
      <DropdownTrigger>
        <Button isIconOnly variant="light" aria-label="Más opciones del producto">
          <IconDots size={20} />
        </Button>
      </DropdownTrigger>
      <DropdownMenu
        aria-label="Opciones del producto"
        items={items}
        onAction={(key) => {
          if (key === "recount") patch({ recount: { ...l.recount, [b]: !waiting }, ...(waiting ? {} : { received: { ...l.received, [b]: undefined }, merged: { ...l.merged, [b]: 0 } }) });
          if (key === "photo") patch({ rephoto: { ...l.rephoto, [b]: photoAsked ? undefined : (l.photo_at?.[b] ?? "0") } });
          if (key === "aside") {
            // While a request is still waiting to leave the store, one more joins it.
            const waitingTrip = useOrderStore.getState().order?.lines.some((x) => sampleState(x, b) === "asked");
            patch({ set_aside: { ...l.set_aside, [b]: aside ? 0 : 1 }, asked: { ...l.asked, [b]: !aside && waitingTrip ? new Date().toISOString() : undefined } as never });
          }
          if (key === "note") onNote?.();
        }}
      >
        {(i) => (
          <DropdownItem key={i.key} startContent={<i.icon size={18} />}>
            {i.title}
          </DropdownItem>
        )}
      </DropdownMenu>
    </Dropdown>
  );
}

/** A short mark on a card, the same look the employee sees. */
const Tag = ({ icon: Icon, tone = "warning", children }: { icon: typeof IconNote; tone?: "warning" | "success"; children: React.ReactNode }) => (
  <p className={`flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-xs ${tone === "success" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>
    <Icon size={14} className="shrink-0" /> {children}
  </p>
);

/** Slides to the height of what is inside, so folding and unfolding a card does not jump. The tint lives here. */
function Grow({ className, children }: { className: string; children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  const still = useReducedMotion();
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setHeight(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <motion.div initial={false} animate={{ height }} transition={{ duration: still ? 0 : 0.2, ease: "easeOut" }} className={`overflow-hidden rounded-2xl ${className}`}>
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

/** One product in one store, the same card whether it matches or not. Once checked it folds to a line. */
function ProductCard({ line: l, branch: b, photo }: { line: OrderLine; branch: BusinessBranch; photo?: string }) {
  const store = useOrderStore.getState();
  const [noteOpen, setNoteOpen] = useState(!!l.receipt_note);
  const [zoom, setZoom] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const lines = useOrderStore((s) => s.order?.lines);
  // One row, several codes: she shares out what the store counted, before or after it had a code.
  const group = l.split ? lines?.filter((x) => x.split?.id === l.split!.id && x.qty[b]) : undefined;
  const splittable = (group ?? [l]).every((x) => isCounted(x, b) && !x.verified?.[b] && !x.unbilled?.[b]);
  const ordered = expectedUnits(l, b, false);
  const counted = countedUnits(l, b);
  const waiting = !!l.recount?.[b];
  const photoAsked = wantsPhoto(l, b);
  const fresh = newPhoto(l, b);
  const samples = Number(l.set_aside?.[b] ?? 0);
  const sample = sampleState(l, b);
  const f = factor(l);
  const got = gotUnits(l, b);
  const fromInvoice = useOrderStore((s) => !!s.order?.from_invoice?.[b]);
  const done = verified(l, b);
  const name = cleanName(l.description) || "Sin descripción";
  // Where it is on the paper, to check it against the invoice.
  const place = invoicePlace(l.source?.[b], [...new Set((lines ?? []).flatMap((x) => x.source?.[b]?.invoice ?? []))]);
  const patch = (change: Partial<OrderLine>) => store.patchLine(l.id, change);
  const review = (value: boolean, extra: Partial<OrderLine> = {}) => patch({ ...extra, verified: { ...l.verified, [b]: value } });
  const tick = () => {
    setExpanded(false);
    review(!done, !done && l.received?.[b] === undefined && got !== null ? { received: { ...l.received, [b]: f ? got / f : got } } : {});
  };
  // Her box is in single units; the order keeps it in its own unit (dozens...).
  const setFinal = (value: string) => {
    const n = Number(value.replace(",", "."));
    const units = Number.isFinite(n) && n >= 0 ? n : 0;
    patch({ received: { ...l.received, [b]: f ? units / f : units } });
  };
  // Opening a new photo is seeing it. Cleared on close: clearing it on open can move the card and take the modal with it.
  const closeZoom = () => {
    setZoom(false);
    if (fresh) patch({ rephoto: { ...l.rephoto, [b]: undefined } });
  };
  const check = (
    <Button isIconOnly radius="full" variant="flat" color={done ? "success" : "default"} isDisabled={!done && (firstCount(l, b) || (uncountedMix(l, b) && l.received?.[b] === undefined))} className={`size-12 min-w-12 shrink-0 ${done ? "" : "bg-light/5"}`} aria-label={done ? "Revisado" : "Marcar como revisado"} aria-pressed={done} onPress={tick}>
      <IconCheck size={24} stroke={3} className={done ? "" : "text-foreground opacity-25"} />
    </Button>
  );

  const fullPhoto = (
    <Modal isOpen={zoom} onClose={closeZoom} placement="center" backdrop="blur" classNames={{ base: "m-3 w-auto max-w-none", closeButton: "end-3 top-3 z-10 bg-background/80 text-xl" }}>
      <ModalContent className="p-2">{photo && <Photo src={photo} alt="Foto de la muestra" fit="object-contain" className="aspect-[4/5] w-[min(calc(100vw-2.5rem),calc(80dvh-8rem))] shrink-0 rounded-xl" />}</ModalContent>
    </Modal>
  );

  // Folded only while nothing is pending on it.
  const foldable = done && !waiting && !photoAsked && !fresh && !samples;
  if (foldable && !expanded) {
    return (
      <Grow className="bg-success/10">
      <div className="flex items-center gap-3 p-2">
        {photo ? (
          <button type="button" aria-label="Ver la foto de la muestra" onClick={() => setZoom(true)} className="shrink-0">
            <Photo src={photo} className="h-12 w-10 rounded-lg" />
          </button>
        ) : (
          <span className="h-12 w-10 shrink-0 rounded-lg bg-light/5" />
        )}
        <button type="button" aria-expanded={false} onClick={() => setExpanded(true)} className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{name}</span>
            {place && <span className="block text-xs text-soft-light">{place}</span>}
            {/* Checked means the amount is right: what ADN still needs stays in sight. */}
            {missingData(l, b).length > 0 && <span className="block text-xs text-warning">Faltan datos</span>}
          </span>
          <b className={`shrink-0 text-lg ${got !== ordered ? "text-warning" : ""}`}>{got}</b>
          <IconChevronDown size={22} className="mr-1 shrink-0 text-success" />
        </button>
      </div>
      {fullPhoto}
      </Grow>
    );
  }

  return (
    <Grow className={waiting || photoAsked || samples || (!done && l.receipt_note) ? "bg-warning/10" : done ? "bg-success/10" : "bg-layer-3"}>
    <div className="flex flex-col gap-3 p-2">
      <div className="flex items-center gap-3">
        {photo ? (
          <button type="button" aria-label="Ver la foto de la muestra" onClick={() => setZoom(true)} className="shrink-0">
            <Photo src={photo} className={`h-12 w-10 rounded-lg ${fresh ? "ring-2 ring-success" : ""}`} />
          </button>
        ) : (
          <span className="h-12 w-10 shrink-0 rounded-lg bg-light/5" />
        )}
        {foldable ? (
          <button type="button" aria-expanded onClick={() => setExpanded(false)} className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left">
            <span className="min-w-0 flex-1 text-sm leading-snug">
              {name}
              {place && <span className="block text-xs text-soft-light">{place}</span>}
            </span>
            <IconChevronUp size={22} className="mr-1 shrink-0 text-success" />
          </button>
        ) : (
          <p className="min-w-0 flex-1 text-sm leading-snug">
            <LineName line={l} text={name} locked={done} />
            {place && <span className="block text-xs text-soft-light">{place}</span>}
          </p>
        )}
        {/* Checked is settled: she unchecks it to ask the store for something. */}
        {!done && <LineMenu line={l} branch={b} onNote={() => setNoteOpen(true)} />}
      </div>
      {/* The suggestions worked out when the invoice was read, here too: she has the sample's photo beside them. */}
      {!done && !l.links[b] && !!l.options?.[b]?.length && (
        <ProductOptions
          text={l.description}
          branch={b}
          options={l.options[b]!}
          ambiguous={l.ambiguous?.[b]}
          first={3}
          onPick={(code, name) => {
            patch({ links: { ...l.links, [b]: { code, name } }, is_new: { ...l.is_new, [b]: false }, suggested: { ...l.suggested, [b]: false } });
            learnFromInvoice(store.order!.id, l, b, { code, name });
          }}
        />
      )}
      <LineData line={l} branch={b} />
      {!done && splittable && (
        <Button size="sm" variant="light" className="self-start text-soft-light" onPress={() => setSplitting(true)}>
          {group ? "Cambiar el reparto" : "Son varios códigos (tallas, colores…)"}
        </Button>
      )}
      {splitting && <SplitSheet line={l} group={group} counted={(group ?? [l]).reduce((n, x) => n + (countedUnits(x, b) ?? 0), 0)} branch={b} onClose={() => setSplitting(false)} />}
      <div className="flex items-start gap-3 text-center">
        <div className="flex-1">
          {/* With an invoice, what should arrive is what it says; her own figure stays beside it when they differ. */}
          <p className="text-xs text-soft-light">{(l.ordered?.[b] !== undefined || fromInvoice) && !l.unbilled?.[b] ? "Factura" : "Pedimos"}</p>
          <p className="flex h-12 items-center justify-center text-xl">{l.unbilled?.[b] || uncountedMix(l, b) ? "—" : (ordered ?? "?")}</p>
          {l.split?.mix && <p className="text-xs text-soft-light">Surtido: {l.split.total} en total</p>}
          {l.ordered?.[b] !== undefined && <p className="text-xs text-warning">{l.ordered[b] ? `Pedimos ${f ? l.ordered[b]! * f : l.ordered[b]}` : "No lo pedimos"}</p>}
        </div>
        <div className="flex-1">
          <p className="flex items-center justify-center gap-1 text-xs text-soft-light">
            {done && <IconLock size={12} />} Llegó
            {/* What the store counted stays in sight once she changes it. */}
            {counted !== null && got !== counted && (
              <span aria-label={`Contaron ${counted}`} className={`ml-1 flex items-center gap-0.5 rounded-md px-1 ${done ? "bg-light/10" : "bg-warning/15 text-warning"}`}>
                <IconUser size={12} /> {counted}
              </span>
            )}
          </p>
          {done ? (
            // Checked: the amount is settled, so it is no longer a box to type in. Tapping it says how to unlock it.
            <button type="button" className={`flex h-12 w-full items-center justify-center text-xl ${got !== ordered ? "text-warning" : ""}`} onClick={() => toast("Quita el chulito para editar", { id: "locked" })}>
              {got}
            </button>
          ) : (
            <Input
              aria-label="Cantidad que llegó"
              type="number"
              inputMode="numeric"
              min={0}
              classNames={{ inputWrapper: "h-12", input: "text-center text-xl" }}
              color={got !== null && got !== ordered ? "warning" : "default"}
              placeholder="?"
              value={String(got ?? "")}
              onValueChange={setFinal}
            />
          )}
        </div>
        <div className="pt-4">{check}</div>
      </div>
      {waiting && <Tag icon={IconRefresh}>{firstCount(l, b) ? "Falta que lo cuenten" : "Lo están contando de nuevo"}</Tag>}
      {photoAsked && <Tag icon={IconCamera}>Pedimos otra foto</Tag>}
      {fresh && <Tag icon={IconCamera} tone="success">Llegó la foto nueva</Tag>}
      {samples > 0 && (
        <div className="flex items-center justify-between gap-2">
          <Tag icon={IconEye}>{sample === "asked" ? `Pedida a la tienda: ${samples}` : "Elegida para ver"}</Tag>
          {sample !== "chosen" && <Button size="sm" variant="flat" onPress={() => patch({ set_aside: { ...l.set_aside, [b]: 0 } })}>Ya la vi</Button>}
        </div>
      )}
      {noteOpen && <Input aria-label="Nota" placeholder="Llegó roto, cambió la referencia…" value={l.receipt_note ?? ""} onValueChange={(receipt_note) => patch({ receipt_note })} />}
      {fullPhoto}
    </div>
    </Grow>
  );
}

/** The list she types into ADN: code, name and the right amount. */
function loadText(order: PurchaseOrder, b: BusinessBranch) {
  return order.lines
    .filter((l) => hasQty(l, b))
    .map((l) => `${l.links[b]?.code ?? ""}\t${cleanName(l.description)}\t${gotUnits(l, b)}`)
    .join("\n");
}

/** The samples she picked while reviewing, asked for all together (one trip from the depot). */
function SampleSheet({ lines, branch: b, photos, secondTrip, label, onAsk, onClose }: { lines: OrderLine[]; branch: BusinessBranch; photos: Photos; secondTrip: boolean; label: string; onAsk: () => void; onClose: () => void }) {
  const units = (l: OrderLine, n: number) => useOrderStore.getState().patchLine(l.id, { set_aside: { ...l.set_aside, [b]: n } });
  return (
    <Modal isOpen onClose={onClose} scrollBehavior="inside" {...SHEET}>
      <ModalContent className="max-h-[80dvh] gap-3 p-4">
        <p className="pr-8 text-base">Muestras a pedir</p>
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {lines.map((l) => {
            const name = cleanName(l.description) || "Sin descripción";
            const n = Number(l.set_aside?.[b] ?? 0);
            const photo = photos[l.id]?.[b];
            return (
              <div key={l.id} className="flex shrink-0 items-center gap-2 rounded-2xl bg-light/5 p-2">
                {photo ? <Photo src={photo} className="h-12 w-10 shrink-0 rounded-lg" /> : <span className="h-12 w-10 shrink-0 rounded-lg bg-light/5" />}
                <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug">{name}</p>
                <Button isIconOnly size="sm" variant="flat" aria-label={`Una menos de ${name}`} isDisabled={n <= 1} onPress={() => units(l, n - 1)}>−</Button>
                <span className="w-5 text-center text-lg">{n}</span>
                <Button isIconOnly size="sm" variant="flat" aria-label={`Una más de ${name}`} onPress={() => units(l, n + 1)}>+</Button>
                <Button isIconOnly size="sm" variant="light" aria-label={`Quitar ${name}`} onPress={() => units(l, 0)}>
                  <IconX size={18} />
                </Button>
              </div>
            );
          })}
        </div>
        {secondTrip && <p className="text-xs text-warning">Ya te llevaron muestras de este pedido: esto es un segundo viaje.</p>}
        <Button color="warning" className="h-12 shrink-0" startContent={<IconEye size={20} />} onPress={onAsk}>
          {label}
        </Button>
      </ModalContent>
    </Modal>
  );
}

/** The last look at ADN, by order and store: changing tab shows it again without asking the store's server. */
type Answer = { arrivals?: LineArrival[]; error?: string; at: Date };
const asked = new Map<string, Answer>();

/**
 * Whether ADN already has this store's goods: its reception notes are read, and once they cover every product the
 * order is marked by itself (by "ADN"). Marking by hand stays for the odd cases (loaded under another code).
 */
function AdnCheck({ order, branch: b, onCopy }: { order: PurchaseOrder; branch: BusinessBranch; onCopy: () => void }) {
  const store = useOrderStore.getState();
  const key = `${order.id}:${b}`;
  const [mine, setMine] = useState(() => asked.get(key));
  const [asking, setAsking] = useState(false);
  const check = () => {
    setAsking(true);
    authFetch(`/api/orders/${order.id}/receipts?branch=${b}`)
      .then((r) => r.json())
      .then((d): Answer => ({ arrivals: d.success ? d.arrivals : undefined, error: d.success ? undefined : d.message, at: new Date() }))
      .catch((): Answer => ({ error: "Error de red", at: new Date() }))
      .then((answer) => {
        asked.set(key, answer);
        setMine(answer);
        setAsking(false);
      });
  };
  useEffect(() => {
    if (!asked.has(key)) check();
    else setMine(asked.get(key));
    // Only when this store's card appears: afterwards she asks with the button.
  }, [key]);

  const result = mine?.arrivals ? pendingInAdn(order.lines, b, mine.arrivals) : null;
  const loaded = !!result && result.checked > 0 && !result.pending.length;
  const mark = (by: string) => useOrderStore.getState().patchOrder({ adn_done: { ...useOrderStore.getState().order?.adn_done, [b]: { at: new Date().toISOString(), by } } }, true);
  const auto = loaded && !order.adn_undone?.[b];
  useEffect(() => {
    if (auto) mark("ADN");
  }, [auto]);

  const missing = !!result && !loaded;
  return (
    <div className={`flex flex-col gap-2 rounded-2xl p-3 text-sm ${missing ? "bg-warning/10" : loaded ? "bg-success/10" : "bg-light/5"}`}>
      {!mine ? (
        <p className="text-soft-light">Revisando ADN...</p>
      ) : !result ? (
        <p className="text-soft-light">No se pudo revisar ADN: {mine.error}</p>
      ) : loaded ? (
        <p className="text-base font-medium text-success">ADN ya tiene todos los productos</p>
      ) : (
        <div>
          <p className="text-base font-medium text-warning">Falta cargar en ADN</p>
          <p className="text-soft-light">
            ADN tiene {result.checked - result.pending.length} de {result.checked} productos
          </p>
          <ul className="mt-1 text-xs text-soft-light">
            {result.pending.slice(0, 4).map((p) => (
              <li key={p.code ?? p.name} className="py-0.5">
                {p.name}: {!p.code ? "sin código" : p.expected === null ? "falta cuántas unidades trae" : p.received ? `ADN tiene ${p.received} de ${p.expected}` : "sin entrada"}
              </li>
            ))}
            {result.pending.length > 4 && <li className="py-0.5">y {result.pending.length - 4} más</li>}
          </ul>
        </div>
      )}
      {mine && <p className="text-xs text-soft-light">Consultado a las {mine.at.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}</p>}
      <Button variant="flat" isLoading={asking} startContent={!asking && <IconRefresh size={16} />} onPress={check}>
        Revisar otra vez
      </Button>
      <div className="flex justify-between gap-2">
        <Button size="sm" variant="light" onPress={() => { store.patchOrder({ adn_undone: { ...order.adn_undone, [b]: false } }); mark("Administración"); }}>
          Marcar a mano
        </Button>
        <Button size="sm" variant="light" onPress={onCopy}>Copiar lista</Button>
      </div>
    </div>
  );
}

/** One store's part of the order, with what it needs at its stage. */
function StoreSection({ order, branch: b, photos }: { order: PurchaseOrder; branch: BusinessBranch; photos: Photos }) {
  const store = useOrderStore.getState();
  // What the store found and she has not identified is apart (FoundProducts) until she does.
  // Surtido rows: once the store counted them all, each code takes what came.
  const finished = !!order.reception?.[b]?.done && !order.reviewed?.[b];
  useEffect(() => {
    if (!finished) return;
    const next = settleMix(order.lines, b);
    if (next !== order.lines) useOrderStore.getState().setLines(next);
  }, [finished, order.lines, b]);
  const mine = order.lines.filter((l) => hasQty(l, b) && !l.found?.[b]);
  // A line without a code cannot be matched with ADN: she is told, not left to notice.
  const codeless = mine.filter((l) => !l.links[b]).length;
  const codelessNote = codeless > 0 && (
    <p className="rounded-xl bg-warning/10 px-3 py-2 text-warning">
      {codeless} {codeless === 1 ? "producto sin código" : "productos sin código"} en {BUSINESS_BRANCH_MAP[b].title}
    </p>
  );
  const unknown = order.lines.filter((l) => hasQty(l, b) && l.found?.[b]).length;
  const counted = mine.filter((l) => isCounted(l, b)).length;
  const rec = order.reception?.[b];
  // A recount she asked for sends the store back to the depot, but she keeps reviewing the rest meanwhile.
  const real = stageOf(order, b);
  const redoing = real === "ARRIVED" && (!!rec?.redo?.length || (!!rec?.done && mine.some((l) => l.recount?.[b])));
  const stage = redoing ? "COUNTED" : real;
  const redoLabel = mine.some((l) => l.recount?.[b] && !firstCount(l, b)) ? "Contando de nuevo" : "Contando";
  // One admin account: nobody types their name.
  const reviewer = "Administración";
  const reviewed = mine.filter((l) => verified(l, b)).length;
  const problems = mine.filter((l) => isProblem(l, b));
  const fine = mine.filter((l) => !isProblem(l, b));
  const sampled = mine.filter((l) => sampleState(l, b) !== "none");
  // "Solo diferencias" keeps what was on screen when she turned it on: a product that starts to match (a recount) stays put.
  const [only, setOnly] = useState<Set<string> | null>(null);
  const shown = only ? mine.filter((l) => only.has(l.id) || isProblem(l, b)) : mine;
  const unmarked = fine.filter((l) => !verified(l, b)).length;
  const pendingData = mine.reduce((n, l) => n + missingData(l, b).length, 0);
  // The review ends only with what ADN will ask for; a product that did not arrive asks for nothing.
  const incomplete = mine.filter((l) => gotUnits(l, b) !== 0 && missingData(l, b).length > 0);
  const now = () => new Date().toISOString();
  const chosen = mine.filter((l) => sampleState(l, b) === "chosen");
  const onTheWay = mine.filter((l) => sampleState(l, b) === "asked").length;
  // She already saw samples of this order: asking again is a second trip.
  const secondTrip = !onTheWay && mine.some((l) => l.asked?.[b] && sampleState(l, b) === "none");
  const [cart, setCart] = useState(false);
  const askLabel = chosen.length === 1 ? "Pedir 1 muestra" : `Pedir ${chosen.length} muestras`;
  const askSamples = () => {
    setCart(false);
    const at = now();
    for (const l of chosen) store.patchLine(l.id, { asked: { ...l.asked, [b]: at } });
  };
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
    if (stage === "LOADED") store.patchOrder({ adn_done: { ...order.adn_done, [b]: undefined } as never, adn_undone: { ...order.adn_undone, [b]: true } }, true);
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
    <section className="flex flex-col gap-3 rounded-3xl bg-layer-2 p-3 max-sm:rounded-none max-sm:bg-transparent max-sm:p-0">
      {redoing && (
        <div className="flex items-center gap-2">
          <h3 className="text-base font-medium">{BUSINESS_BRANCH_MAP[b].title}</h3>
          <Chip size="sm" variant="flat" color={redoing ? "warning" : STAGE_COLOR[stage]}>{redoing ? redoLabel : STAGE_TITLE[stage]}</Chip>
        </div>
      )}

      {(stage === "SENT" || stage === "ARRIVED" || stage === "COUNTED") && <InvoiceScan order={order} branch={b} />}

      {(stage === "ARRIVED" || stage === "COUNTED") && <FoundProducts order={order} branch={b} photos={photos} />}

      {stage === "SENT" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-soft-light">Esperando la mercancía. El empleado avisa cuando llegue.</p>
          <Button size="sm" variant="flat" className="ml-auto" onPress={() => store.patchOrder({ arrival: { ...order.arrival, [b]: stamp("Administración") } }, true)}>
            Ya llegó (avisar yo)
          </Button>
        </div>
      )}

      {/* An invoice's rows can still be given their product while the goods travel or are counted, as in the draft. */}
      {(stage === "SENT" || stage === "ARRIVED") && mine.length > 0 && !!order.from_invoice?.[b] && <InvoiceDraft order={order} branch={b} sent locked={stage === "ARRIVED"} />}

      {/* Any other order, to look at: she changes nothing here until the store finishes. */}
      {(stage === "SENT" || stage === "ARRIVED") && mine.length > 0 && !order.from_invoice?.[b] && (
        <div className="flex flex-col gap-1">
          <p className="px-1 text-sm text-soft-light">Productos ({mine.length})</p>
          {mine.map((l) => (
            <div key={l.id} className="flex items-center gap-3 rounded-2xl bg-light/5 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p>{cleanName(l.description)}</p>
                <p className="text-xs text-soft-light">{[l.links[b] ? `${l.links[b]!.code} ${l.links[b]!.name}` : "", l.cost ? `costo ${costOf(l, b)}` : ""].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="shrink-0 text-soft-light">{sayQty(l.qty[b]!, l.unit, linePieces(l))}</span>
            </div>
          ))}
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
{!problems.length && <p className="text-sm text-success">Todo lo contado coincide con lo pedido.</p>}
          {(problems.length > 0 || only || unmarked > 0) && (
            <div className="flex gap-2">
              {(problems.length > 0 || only) && (
                <Button size="sm" variant="flat" className="flex-1" color={only ? "warning" : "default"} aria-pressed={!!only} onPress={() => setOnly(only ? null : new Set(problems.map((l) => l.id)))}>
                  {only ? "Ver todos" : `Solo diferencias (${problems.length})`}
                </Button>
              )}
              {unmarked > 0 && (
                <Button size="sm" variant="flat" className="flex-1" onPress={markAll}>Marcar correctos ({unmarked})</Button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
            {shown.map((l) => (
              <ProductCard key={l.id} line={l} branch={b} photo={photos[l.id]?.[b]} />
            ))}
          </div>
          {/* The cart is there while there is something in it. */}
          {chosen.length > 0 && (
            <div className="h-16 shrink-0">
              {/* Android-style: pinned to the corner, above the phone's bottom bar. The box around it keeps the list's end clear. */}
              <div className="fixed bottom-8 right-8 z-30 max-sm:bottom-28">
              <Badge content={chosen.length} color="default" size="lg" classNames={{ badge: "bg-background text-warning border-warning font-semibold" }}>
                <Button isIconOnly color="warning" radius="full" variant="shadow" className="size-14 min-w-14" aria-label={askLabel} onPress={() => setCart(true)}>
                  <IconEye size={26} />
                </Button>
              </Badge>
              </div>
            </div>
          )}
          {cart && chosen.length > 0 && <SampleSheet lines={chosen} branch={b} photos={photos} secondTrip={secondTrip} label={askLabel} onAsk={askSamples} onClose={() => setCart(false)} />}
          {onTheWay > 0 && <p className="text-xs text-warning">{onTheWay === 1 ? "1 muestra pedida." : `${onTheWay} muestras pedidas.`}</p>}
          <AddProduct order={order} branch={b} />
          {reviewed === mine.length && !chosen.length && !redoing && !unknown && (
            // In sight as soon as it can be pressed: at the end of a long list it was missed.
            <div className="sticky -bottom-3 z-20 -mb-3 shrink-0 bg-layer-2 pb-3 pt-2">
            {incomplete.length > 0 ? (
              <Button color="warning" variant="flat" className="h-14 w-full" onPress={() => setOnly(new Set(incomplete.map((l) => l.id)))}>
                Faltan datos en {incomplete.length} {incomplete.length === 1 ? "producto" : "productos"} · Ver
              </Button>
            ) : (
              <>
              <p className="pb-1 text-center text-sm text-success">Todo revisado. Toca para terminar.</p>
              <Button color="success" className="h-16 w-full text-lg font-semibold shadow-[0_0_24px] shadow-success/50" startContent={<IconCheck size={24} stroke={3} />} onPress={() => {
                for (const l of sampled) store.patchLine(l.id, { set_aside: { ...l.set_aside, [b]: 0 } });
                store.patchOrder({ reviewed: { ...order.reviewed, [b]: stamp(reviewer) } }, true);
              }}>
                Terminar revisión de {BUSINESS_BRANCH_MAP[b].title}
              </Button>
              </>
            )}
            </div>
          )}
        </>
      )}

      {(stage === "COUNTED" || stage === "REVIEWED") && mine.some((l) => asks(l, b)) && <LinkOneByOne orderId={order.id} branch={b} count={mine.filter((l) => asks(l, b)).length} />}

      {(stage === "REVIEWED" || stage === "LOADED") && (
        <>
          {/* Only La Fría's depot has the printer program yet. */}
          {b === "la-fria" && <OrderLabelsButton branch={b} order={order} />}
          <div className="-mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-soft-light">{order.reviewed?.[b]?.at ? `Revisado el ${day(order.reviewed[b]!.at)}` : ""}</p>
            {stage === "REVIEWED" && <Button size="sm" variant="light" onPress={undo}>Volver a revisar</Button>}
          </div>
          {stage === "REVIEWED" ? (
            <>
              {codelessNote}
              <AdnCheck order={order} branch={b} onCopy={copy} />
              <AdnNotes orderId={order.id} branch={b} of={mine.length} />
            </>
          ) : (
            <>
              {codelessNote}
              {/* Done is one line; the note and the buttons open on a tap. */}
              <Accordion className="shrink-0 rounded-2xl bg-success/10 px-3" itemClasses={{ trigger: "py-3", title: "text-base font-medium text-success", subtitle: "text-soft-light", content: "flex flex-col gap-2 pb-3 pt-0 text-sm" }}>
                <AccordionItem
                  key="adn"
                  aria-label="Ya está en ADN"
                  title="Ya está en ADN"
                  subtitle={`Cargado el ${day(order.adn_done?.[b]?.at)}${order.adn_done?.[b] && order.adn_done[b]!.by !== "ADN" ? " (marcado a mano)" : ""}${order.adn_loaded?.[b] ? ` (nota ${order.adn_loaded[b]!.note})` : ""}`}
                >
                  <AdnNotes orderId={order.id} branch={b} of={mine.length} />
                  <Button variant="flat" onPress={undo}>Volver a «Rectificado»</Button>
                  <Button size="sm" variant="light" className="self-end" onPress={copy}>Copiar lista</Button>
                </AccordionItem>
              </Accordion>
            </>
          )}
          <LoadedProducts lines={mine} branch={b} gotUnits={gotUnits} locked={stage === "LOADED"} pendingData={stage === "REVIEWED" ? pendingData : 0} />
        </>
      )}

    </section>
  );
}

/**
 * The stores of an order, each at its own stage (en camino, en el depósito, contado, rectificado, cargado en ADN):
 * a store never waits for the other. Written for someone who is not technical: single units and plain words.
 * With two stores, one tab each.
 */
export default function OrderRectify({ order }: { order: PurchaseOrder }) {
  const current = useParams().branch as BusinessBranch;
  const stores = storesOf(order.lines);
  // Opens on the store that waits for her (to review, then to load into ADN), else the one she is in. Chosen once: it never jumps.
  const [tab, setTab] = useState<BusinessBranch>(
    () => (["COUNTED", "REVIEWED"] as const).map((s) => stores.find((b) => stageOf(order, b) === s)).find(Boolean) ?? (stores.includes(current) ? current : (stores[0] ?? current)),
  );

  // Links to the employees' photos (they stand in for the physical sample).
  const [photos, setPhotos] = useState<Photos>({});
  // A link per version of each photo: only the one that changed gets a new link, the others do not load again.
  const held = useRef<{ photos: Photos; versions: Record<string, string> }>({ photos: {}, versions: {} });
  const photoKey = order.lines.map((l) => [...Object.values(l.photo ?? {}), ...Object.values(l.photo_at ?? {})].join()).join("|");
  const saved = useOrderStore((s) => s.save === "saved");
  const unlinked = saved && order.lines.some((l) => Object.keys(l.photo ?? {}).some((b) => !photos[l.id]?.[b as BusinessBranch]));
  useEffect(() => {
    if (!photoKey.replace(/\|/g, "")) return;
    authFetch(`/api/orders/${order.id}/photos`).then((r) => r.json()).then((d) => {
      if (!d.success) return;
      const next: Photos = d.photos;
      const versions: Record<string, string> = {};
      for (const l of order.lines) {
        for (const b of Object.keys(next[l.id] ?? {}) as BusinessBranch[]) {
          const k = `${l.id}.${b}`;
          versions[k] = l.photo_at?.[b] ?? "";
          const old = held.current.photos[l.id]?.[b];
          if (old && held.current.versions[k] === versions[k]) next[l.id][b] = old;
        }
      }
      held.current = { photos: next, versions };
      setPhotos(next);
    }).catch(() => {});
  }, [order.id, photoKey, unlinked]);

  // The warehouse works meanwhile (arrivals, counts, photos): picked up as it happens. The slow timer covers a signal
  // that landed while she was saving.
  useReceptionSignal(stores, () => useOrderStore.getState().refresh());
  useEffect(() => {
    const t = setInterval(() => useOrderStore.getState().refresh(), 30000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex shrink-0 flex-col gap-3">
      {stores.length > 0 && (
        <Tabs fullWidth selectedKey={tab} onSelectionChange={(k) => setTab(k as BusinessBranch)} aria-label="Tienda" classNames={{ base: "shrink-0", tab: "h-auto py-1.5" }}>
          {BUSINESS_BRANCHES.map((b) => (
            <Tab
              key={b}
              title={
                <span className="flex flex-col leading-tight">
                  <span className="text-sm font-medium">{BUSINESS_BRANCH_MAP[b].title}</span>
                  <span className="text-xs text-soft-light">{stores.includes(b) ? STAGE_TITLE[stageOf(order, b)] : "Sin productos"}</span>
                </span>
              }
            />
          ))}
        </Tabs>
      )}
      {stores.includes(tab) ? (
        <StoreSection key={tab} order={order} branch={tab} photos={photos} />
      ) : (
        stores.length > 0 && (
          // The other store bought in the same purchase: its invoice joins this order.
          <div className="flex flex-col gap-3">
            <InvoiceScan key={tab} order={order} branch={tab} label={`Agregar factura de ${BUSINESS_BRANCH_MAP[tab].title}`} />
            <p className="text-center text-sm text-soft-light">Este pedido no trae mercancía para {BUSINESS_BRANCH_MAP[tab].title}.</p>
          </div>
        )
      )}
    </div>
  );
}
