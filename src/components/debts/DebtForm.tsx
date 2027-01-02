"use client";

import { MAIN_BUTTON } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import { concepts, CURRENCIES, Currency } from "@/utils/debts";
import { caracasDay } from "@/utils/checkout.utils";
import { formatNumber, liveFormat, parseNumber } from "@/utils/number-input";
import { uniqueSuppliers } from "@/utils/orders.utils";
import type { DebtBody } from "@/validations/debt.validations";
import { Accordion, AccordionItem, Autocomplete, AutocompleteItem, Button, Input, Switch } from "@heroui/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import DayInput from "./DayInput";
import { INPUT } from "./fields";

export { INPUT };
/** A "." typed by hand at the end is the decimal mark; the box's own dots are grouping. */
export const typed = (next: string, before: string) => liveFormat(next, next.length === before.length + 1 && next.endsWith(".") ? next.length - 1 : null).text;

/** Sends one debt change and says why when it fails. True when it was saved. */
export async function sendDebt(url: string, method: "POST" | "PATCH", body: unknown) {
  const d = await authFetch(url, { method, body: JSON.stringify(body) })
    .then((r) => r.json())
    .catch(() => null);
  if (!d?.success) toast.error(d?.message ?? "No se pudo guardar");
  return !!d?.success;
}

export function CurrencyPick({ value, onChange, disabled }: { value: Currency; onChange: (c: Currency) => void; disabled?: boolean }) {
  return (
    <div className="flex gap-2" role="group" aria-label="Moneda">
      {CURRENCIES.map((c) => (
        <Button key={c} size="sm" isDisabled={disabled && c !== value} variant="flat" aria-pressed={c === value} className={`h-10 flex-1 ${c === value ? MAIN_BUTTON : ""}`} onPress={() => onChange(c)}>
          {c === "BS" ? "Bs" : c}
        </Button>
      ))}
    </div>
  );
}

/** What is optional, folded: it slides open. */
export function More({ title, hint, open, children }: { title: string; hint: string; open?: boolean; children: React.ReactNode }) {
  return (
    <Accordion isCompact className="rounded-2xl bg-light/5 px-3" defaultExpandedKeys={open ? ["more"] : []} itemClasses={{ title: "text-sm", subtitle: "text-xs", content: "flex flex-col gap-3 pb-3 pt-0" }}>
      <AccordionItem key="more" aria-label={title} title={title} subtitle={hint}>
        {children}
      </AccordionItem>
    </Accordion>
  );
}

/** One-tap values under a box, in a row that slides. */
function Chips({ label, options, value, onPick }: { label: string; options: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="flex h-8 shrink-0 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label={label}>
      {options.map((o) => (
        <Button key={o} size="sm" radius="full" variant="flat" aria-pressed={o === value} className={`shrink-0 ${o === value ? MAIN_BUTTON : ""}`} onPress={() => onPick(o)}>
          {o}
        </Button>
      ))}
    </div>
  );
}

/** The last quick picks, so a form opened again shows its chips at once. `creditors: null` = not known yet. */
let lastQuick: { concepts: string[]; creditors: string[] | null } = { concepts: concepts([]), creditors: null };

/**
 * A new debt, or the correction of one (`id`). `initial` fills it from an order's invoice or a scanned paper.
 * By hand only who, how much and the currency are asked; the rest waits under "Más detalles". `fixed`: the creditor is known.
 */
export default function DebtForm({ id, initial, paid, fixed, onSaved }: { id?: string; initial?: Partial<DebtBody>; paid?: boolean; fixed?: boolean; onSaved: () => void }) {
  // What came filled from a paper is shown to be checked.
  const open = !!(id || initial?.order_id || initial?.photo);
  const [date, setDate] = useState(initial?.date || caracasDay(new Date()));
  const [cash, setCash] = useState(!!initial?.cash);
  const [creditor, setCreditor] = useState(initial?.creditor ?? "");
  const [concept, setConcept] = useState(initial?.concept ?? "");
  const [amount, setAmount] = useState(formatNumber(initial?.amount));
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? "USD");
  const [due, setDue] = useState(initial?.due ?? "");
  const [names, setNames] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [quick, setQuick] = useState(lastQuick);

  useEffect(() => {
    // Only suggestions: writing a landlord here must not add them to Proveedores.
    authFetch("/api/suppliers")
      .then((r) => r.json())
      .then((d) => d.success && setNames(uniqueSuppliers(d.names)))
      .catch(() => {});
    authFetch("/api/debts?quick=1")
      .then((r) => r.json())
      .then((d) => d.success && setQuick((lastQuick = d)))
      .catch(() => {});
  }, []);

  const value = parseNumber(amount);
  const save = async () => {
    setSaving(true);
    const debt: DebtBody = { creditor: creditor.trim(), concept: concept.trim(), amount: value!, currency, date, due: cash ? "" : due, cash, photo: initial?.photo, order_id: initial?.order_id ?? null, branch: initial?.branch ?? null };
    if (await sendDebt(id ? `/api/debts/${id}` : "/api/debts", id ? "PATCH" : "POST", id ? { action: "edit", debt } : debt)) onSaved();
    setSaving(false);
  };

  return (
    <div className="flex flex-col gap-3">
      {!fixed && (
        <div className="flex flex-col gap-2">
          <Autocomplete
            aria-label="A quién le debes"
            label="A quién le debes"
            allowsCustomValue
            isClearable={false}
            defaultItems={names.map((name) => ({ name }))}
            inputValue={creditor}
            onInputChange={setCreditor}
            inputProps={{ classNames: INPUT }}
          >
            {(item) => <AutocompleteItem key={item.name}>{item.name}</AutocompleteItem>}
          </Autocomplete>
          {/* Its place is kept while they load, so nothing below jumps. */}
          {quick.creditors?.length === 0 ? (
            <p className="flex h-8 shrink-0 items-center px-1 text-xs text-soft-light">Aquí saldrán los proveedores recientes.</p>
          ) : (
            <Chips label="Proveedores recientes" options={quick.creditors ?? []} value={creditor} onPick={setCreditor} />
          )}
        </div>
      )}
      <CurrencyPick value={currency} onChange={setCurrency} disabled={paid} />
      <Input label="Monto" inputMode="decimal" value={amount} onValueChange={(v) => setAmount(typed(v, amount))} classNames={INPUT} />
      <More title="Más detalles" hint="Concepto, fecha, de contado" open={open}>
          <div className="flex flex-col gap-2">
            <Input label="Concepto" placeholder="Factura, alquiler, préstamo…" value={concept} onValueChange={setConcept} classNames={INPUT} />
            <Chips label="Conceptos frecuentes" options={quick.concepts} value={concept} onPick={setConcept} />
          </div>
          <DayInput label="Fecha de la factura o deuda" max={caracasDay(new Date())} value={date} onChange={setDate} />
          {!id && (
            <Switch isSelected={cash} onValueChange={setCash} classNames={{ label: "text-sm" }}>
              Ya la pagué (de contado)
            </Switch>
          )}
          <DayInput label="Fecha límite (opcional)" value={cash ? "" : due} onChange={setDue} clearable isDisabled={cash} />
      </More>
      <Button className={`h-12 ${MAIN_BUTTON}`} isLoading={saving} isDisabled={creditor.trim().length < 2 || !value || value <= 0 || !date || date > caracasDay(new Date())} onPress={save}>
        {id ? "Guardar cambios" : cash ? "Anotar compra pagada" : "Anotar deuda"}
      </Button>
    </div>
  );
}
