"use client";

import { Amount, AMOUNT_FIELD } from "@/components/orders/LineData";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import useInventory, { patchInventory } from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { filterInventory } from "@/utils/inventory.utils";
import { searchWords } from "@/utils/invoice-match";
import { setPriceCode } from "@/utils/product-names";
import { familyOptions, matchWords } from "@/utils/product-match";
import { joinSplit, splitAgain, splitLine, splitTotal, settleMix, splitCounted } from "@/utils/split-line";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { Button, Input, Modal, ModalContent } from "@heroui/react";
import { IconCheck } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** One invoice row that is several of our codes: she marks them, and says how many of each if the supplier told. */
export function SplitSheet({ line, group, counted, branch: b, onClose }: { line: OrderLine; /** In the review: what the store counted, which the codes must add up to. */ counted?: number; /** An earlier split of that row, to change it. */ group?: OrderLine[]; branch: BusinessBranch; onClose: () => void }) {
  const [l] = useState(() => (group ? joinSplit(group, b) : line));
  const ids = new Set(group ? group.map((x) => x.id) : [l.id]);
  /** One code is enough to undo a split. */
  const least = group ? 1 : 2;
  const { snapshot } = useInventory(b);
  const invoiced = splitTotal(l, b);
  const total = counted ?? invoiced.total;
  const unit = counted === undefined ? invoiced.unit : "und";
  // What she typed; until then, the row's family if it has one, or its words.
  const [typed, setSearch] = useState<string>();
  const family = useMemo(() => (snapshot ? familyOptions(l.description, l.options?.[b] ?? [], snapshot.products).search : null), [snapshot, l, b]);
  const search = typed ?? family ?? matchWords(l.search?.[b] ?? searchWords(l.description)).join(" ");
  // What this supplier's text was last time comes already marked.
  const [picked, setPicked] = useState<{ code: string; name: string }[]>(() => (group ? group.map((x) => x.links[b]!) : l.ambiguous?.[b] ? (l.options?.[b] ?? []) : []));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(group && counted === undefined && !group[0].split!.mix ? group.map((x) => [x.links[b]!.code, String(x.qty[b])]) : []));
  const [step, setStep] = useState<"codes" | "amounts">("codes");

  const taken = new Set(useOrderStore.getState().order!.lines.flatMap((x) => (!ids.has(x.id) && x.qty[b] && x.links[b] ? [x.links[b]!.code] : [])));
  const found = search.trim() ? filterInventory(snapshot?.products ?? [], { search, category: "", maxStock: null }).slice(0, 60) : [];
  const has = (code: string) => picked.some((p) => p.code === code);
  const toggle = (code: string, name: string) => setPicked((all) => (has(code) ? all.filter((p) => p.code !== code) : [...all, { code, name }]));

  const given = picked.map((p) => Number(amounts[p.code] || 0));
  const surtido = given.every((n) => !n);
  const sum = given.reduce((x, y) => x + y, 0);
  const exact = given.every((n) => n > 0) && sum === total;
  const valid = picked.length === 1 || (counted === undefined ? (surtido ? total >= picked.length : exact) : exact && picked.length <= invoiced.total);

  const save = () => {
    const store = useOrderStore.getState();
    const picks = picked.map((p, i) => ({ ...p, qty: surtido || counted !== undefined ? null : given[i] }));
    const made = group ? splitAgain(group, b, picks, () => crypto.randomUUID()) : splitLine(l, b, picks, () => crypto.randomUUID());
    // Where the row was.
    const first = group?.[0].id ?? l.id;
    const ready = counted === undefined ? made : splitCounted(made, b, Object.fromEntries(picked.map((p, i) => [p.code, picked.length === 1 ? counted : given[i]])), group?.[0] ?? line);
    const lines = store.order!.lines.flatMap((x) => (x.id === first ? ready : ids.has(x.id) ? [] : [x]));
    store.setLines(counted === undefined ? lines : settleMix(lines, b));
    // The supplier's memory keeps every code of this text.
    const row = l.source?.[b];
    if (row) authFetch(`/api/orders/${store.order!.id}/invoice`, { method: "PUT", body: JSON.stringify({ rows: [{ ...row, link: picked[0], also: picked.slice(1), piezas: null }] }) }).catch(() => {});
    onClose();
  };

  return (
    <Modal isOpen onClose={onClose} {...SHEET} classNames={{ ...SHEET.classNames, base: `${SHEET.classNames.base} h-[90dvh] sm:h-[80dvh]` }}>
      <ModalContent className="gap-3 overflow-hidden p-4">
        <div className="shrink-0 pr-8">
          <p className="text-base">{l.description}</p>
          <p className="text-xs text-soft-light">
            Repartir {money.format(total)} {unit} en varios códigos
          </p>
        </div>
        {step === "codes" ? (
          <>
            <Input aria-label="Buscar productos" placeholder="Buscar en el inventario" isClearable value={search} onValueChange={setSearch} className="shrink-0" classNames={{ input: "text-base" }} />
            {found.some((p) => !has(p.code) && !taken.has(p.code)) && (
              <Button size="sm" variant="light" className="shrink-0 self-end text-soft-light" onPress={() => setPicked((all) => [...all, ...found.filter((p) => !taken.has(p.code) && !all.some((x) => x.code === p.code))])}>
                Marcar los {found.filter((p) => !taken.has(p.code)).length} de la lista
              </Button>
            )}
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              {/* The marked ones stay in sight whatever she searches. */}
              {[...picked.filter((p) => !found.some((f) => f.code === p.code)), ...found].map((p) => {
                const full = snapshot?.products.find((x) => x.code === p.code);
                return (
                  <button key={p.code} type="button" aria-pressed={has(p.code)} disabled={taken.has(p.code)} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm disabled:opacity-40 ${has(p.code) ? "bg-success/15" : "bg-light/5"}`} onClick={() => toggle(p.code, p.name)}>
                    <span className="min-w-0 flex-1">
                      {full?.name ?? p.name}
                      <span className="block text-xs text-soft-light">
                        {p.code}
                        {full ? ` · venta $${money.format(full.price)} · existencia ${money.format(full.stock)}` : ""}
                        {taken.has(p.code) ? " · ya está en el pedido" : ""}
                      </span>
                    </span>
                    {has(p.code) && <IconCheck size={18} className="shrink-0 text-success" />}
                  </button>
                );
              })}
              {!!search.trim() && !!snapshot && !found.length && <p className="text-xs text-soft-light">Sin resultados</p>}
            </div>
            <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} isDisabled={picked.length < least} onPress={() => setStep("amounts")}>
              {picked.length < least ? "Marca al menos dos" : `Seguir con ${picked.length}`}
            </Button>
          </>
        ) : (
          <>
            <p className="shrink-0 text-xs text-soft-light">{counted === undefined ? "Si el proveedor dijo cuántas vienen de cada uno, escríbelas. Si vienen surtidas, déjalas vacías: los empleados cuentan cada uno y tú apruebas después." : `Contaron ${money.format(counted)}. Escribe cuántas son de cada código.`}</p>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              {picked.map((p) => (
                <div key={p.code} className="flex shrink-0 items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm">
                    {p.name}
                    <span className="block text-xs text-soft-light">{p.code}</span>
                  </p>
                  <Input type="number" inputMode="numeric" aria-label={`Cantidad de ${p.name}`} className="w-24" classNames={{ inputWrapper: AMOUNT_FIELD, input: "text-center text-base" }} value={amounts[p.code] ?? ""} onValueChange={(v) => setAmounts((all) => ({ ...all, [p.code]: v }))} />
                </div>
              ))}
            </div>
            {(counted !== undefined || !surtido) && sum !== total && (
              <p className="shrink-0 text-center text-sm text-warning">
                Suman {money.format(sum)} de {money.format(total)}
              </p>
            )}
            <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} isDisabled={!valid} onPress={save}>
              {picked.length === 1 ? `Los ${money.format(total)} son de este` : surtido && counted === undefined ? `Que los empleados cuenten cada uno (${money.format(total)} en total)` : `Repartir en ${picked.length} códigos`}
            </Button>
            <Button variant="light" className="shrink-0" onPress={() => setStep("codes")}>
              Cambiar los códigos
            </Button>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

/**
 * A helper, never required: cost and sale price for several codes of one split row at once. Only what she types changes,
 * and only on the codes left marked (the biggest sizes may sell for more).
 */
export function GroupPriceSheet({ lines, branch: b, onClose }: { lines: OrderLine[]; branch: BusinessBranch; onClose: () => void }) {
  const { snapshot } = useInventory(b);
  /** The figure they all have, or empty when they differ. */
  const common = (of: (l: OrderLine) => number | null | undefined) => (new Set(lines.map(of)).size === 1 ? String(of(lines[0]) ?? "") : "");
  const [cost, setCost] = useState(() => common((l) => l.cost));
  const [price, setPrice] = useState(() => common((l) => l.price));
  const [out, setOut] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const marked = lines.filter((l) => !out.has(l.id));
  const sale = Number(price);
  const ids = new Set(marked.map((l) => l.id));
  const changing = sale > 0 ? marked.flatMap((l) => snapshot?.products.find((p) => p.code === l.links[b]?.code) ?? []).filter((p) => p.price !== sale) : [];
  const nothing = !marked.length || (!(Number(cost) > 0) && !(sale > 0));

  const keep = () => {
    const store = useOrderStore.getState();
    store.setLines(store.order!.lines.map((l) => (ids.has(l.id) ? { ...l, ...(Number(cost) > 0 ? { cost: Number(cost) } : {}), ...(sale > 0 ? { price: sale } : {}) } : l)));
  };
  const change = async () => {
    setBusy(true);
    try {
      const proposalId = crypto.randomUUID();
      const send = async (body: object) => {
        const d = await authFetch("/api/assistant/price", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
        if (!d.success) throw new Error(d.message);
      };
      await send({ action: "apply_batch", proposalId, items: changing.map((p) => ({ branch: b, code: p.code, from: p.price, price: sale })) });
      const before = changing.map((p) => ({ code: p.code, name: p.name, price: p.price }));
      for (const p of changing) patchInventory(b, p.code, { name: setPriceCode(p.name, sale).name, price: sale });
      keep();
      toast.success(`Precio cambiado en ${changing.length} productos`, {
        duration: 6000,
        action: { label: "Deshacer", onClick: () => send({ action: "undo", proposalId }).then(() => { before.forEach((p) => patchInventory(b, p.code, p)); toast.success("Quedó como antes"); }, (e) => toast.error(e.message)) },
      });
      onClose();
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "No se pudo cambiar en ADN");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="max-h-[90dvh] gap-3 p-4">
        <p className="pr-8 text-base">Costo y precio en lote</p>
        <p className="text-xs text-soft-light">Desmarca los que valen distinto. Lo que dejes vacío no cambia.</p>
        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
          {lines.map((l) => {
            const on = !out.has(l.id);
            const now = snapshot?.products.find((p) => p.code === l.links[b]?.code);
            return (
              <button key={l.id} type="button" aria-pressed={on} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${on ? "bg-success/15" : "bg-light/5"}`} onClick={() => setOut((all) => new Set(on ? [...all, l.id] : [...all].filter((x) => x !== l.id)))}>
                <span className="min-w-0 flex-1">
                  {now?.name ?? l.links[b]?.name}
                  <span className="block text-xs text-soft-light">
                    {l.cost ? `costo $${money.format(l.cost)}` : "sin costo"}
                    {now ? ` · venta $${money.format(now.price)}` : ""}
                  </span>
                </span>
                {on && <IconCheck size={18} className="shrink-0 text-success" />}
              </button>
            );
          })}
        </div>
        <Amount valueIsNumericString label={`Costo por ${lines[0].unit}`} startContent="$" value={cost} onValueChange={(v) => setCost(v.value)} className="shrink-0" classNames={{ inputWrapper: AMOUNT_FIELD }} />
        <Amount valueIsNumericString label="Precio de venta" startContent="$" value={price} onValueChange={(v) => setPrice(v.value)} className="shrink-0" classNames={{ inputWrapper: AMOUNT_FIELD }} />
        {changing.length > 0 && (
          <Button variant="flat" color="warning" className="h-12 shrink-0" isLoading={busy} onPress={change}>
            Cambiar el precio en ADN ya ({changing.length})
          </Button>
        )}
        <Button
          className={`h-12 shrink-0 ${MAIN_BUTTON}`}
          isDisabled={busy || nothing}
          onPress={() => {
            keep();
            onClose();
          }}
        >
          Guardar en el pedido
        </Button>
      </ModalContent>
    </Modal>
  );
}
