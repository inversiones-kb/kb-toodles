"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import { patchInventory } from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { bareName, priceCode } from "@/utils/product-names";
import { Button, Checkbox, Input } from "@heroui/react";
import { IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import { NumericFormat } from "react-number-format";
import { toast } from "sonner";

const post = async (body: unknown) => {
  const d = await authFetch("/api/assistant/price", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  if (!d.success) throw new Error(d.message);
  return d;
};

type Values = { name: string; price: number };

type Change = { branch: BusinessBranch; code: string; from: Values; to: Values; onDone: (now: Values) => void };

/**
 * Changes existing products in ADN now (the same product in both stores, say), with ONE notice and one "Deshacer" for
 * what got written. Each `onDone` gets what ADN holds after it. False if any of them was not fully taken.
 */
export function changeAllInAdn(changes: Change[]) {
  // She goes on while ADN answers: the notice follows the change from here.
  const id = toast.loading(`Cambiando en ADN: ${changes[0]?.to.name ?? ""}`);
  // On screen at once. What ADN did not take goes back.
  for (const c of changes) patchInventory(c.branch, c.code, c.to);
  // One at a time: each write opens the store's write window and closes it.
  const done = queue.then(() => write(changes, id));
  queue = done.catch(() => {});
  return done;
}

let queue: Promise<unknown> = Promise.resolve();

async function write(changes: Change[], id: string | number) {
  const written: { c: Change; proposalId: string }[] = [];
  let problem = "";
  let partly = false;
  for (const c of changes) {
    const proposalId = crypto.randomUUID();
    try {
      const d = await post({ action: "edit", proposalId, branch: c.branch, code: c.code, from: c.from.price, fromName: c.from.name, price: c.to.price, name: c.to.name });
      const got = d.outcome[0] as { price: boolean; name: boolean };
      const now = { name: got.name ? c.to.name : c.from.name, price: got.price ? c.to.price : c.from.price };
      if (got.price && got.name) written.push({ c, proposalId });
      else partly = true;
      patchInventory(c.branch, c.code, now);
      c.onDone(now);
    } catch (error) {
      patchInventory(c.branch, c.code, c.from);
      problem = `${BUSINESS_BRANCH_MAP[c.branch].title}: ${error instanceof Error && error.message ? error.message : "no se pudo cambiar en ADN"}`;
    }
  }
  const undo = async () => {
    try {
      for (const { c, proposalId } of written) {
        await post({ action: "undo", proposalId });
        patchInventory(c.branch, c.code, c.from);
        c.onDone(c.from);
      }
      toast.success("Quedó como antes");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };
  const action = { id, duration: 6000, ...(written.length ? { action: { label: "Deshacer", onClick: undo } } : {}) };
  const where = written.map(({ c }) => BUSINESS_BRANCH_MAP[c.branch].title).join(" y ");
  if (problem) toast.error(written.length ? `Cambiado solo en ${where}. ${problem}` : problem, action);
  else if (partly) toast.warning("ADN solo tomó una parte del cambio. Revísalo allá.", action);
  else toast.success(written.length > 1 ? `Cambiado en ADN: ${where}` : "Cambiado en ADN", action);
  return !problem && !partly;
}

export const changeInAdn = (branch: BusinessBranch, code: string, from: Values, to: Values, onDone: (now: Values) => void) => changeAllInAdn([{ branch, code, from, to, onDone }]);

/** An existing product's name and sale price, changed in ADN right away (the same confirmed, undoable write as the assistant's). */
export default function AdnEdit({ branch: b, code, name, price, onDone, compact, also }: { /** Just a pencil, for a row of a list. */ compact?: boolean; /** The same product in the other store: changed along, unless she unticks it. */ also?: { branch: BusinessBranch; code: string; name: string; price: number } | null; branch: BusinessBranch; code: string; name: string; price: number; onDone: (name: string, price: number, at: BusinessBranch) => void }) {
  const [open, setOpen] = useState(false);
  const [newName, setName] = useState(() => bareName(name));
  const [newPrice, setPrice] = useState<number | undefined>(price);
  const [along, setAlong] = useState(true);
  // Her name and the price's code are two things: the code is never typed.
  const bare = bareName(newName);
  const full = bare && newPrice ? `${bare} ${priceCode(newPrice)}` : "";
  const differs = (v: Values) => !!full && (full !== v.name || newPrice !== v.price);
  const other = along && also ? also : null;
  const changed = differs({ name, price }) || (!!other && differs(other));

  if (!open) {
    const start = () => { setName(bareName(name)); setPrice(price); setOpen(true); };
    if (compact) {
      return (
        <Button isIconOnly size="sm" variant="light" aria-label={`Cambiar nombre o precio de ${name}`} onPress={start}>
          <IconPencil size={16} />
        </Button>
      );
    }
    return (
      <Button variant="flat" className="h-11 w-full shrink-0 basis-auto" startContent={<IconPencil size={18} />} onPress={start}>
        Cambiar nombre o precio
      </Button>
    );
  }
  const save = () => {
    const to = { name: full, price: newPrice! };
    changeAllInAdn([
      { branch: b, code, from: { name, price }, to, onDone: (now: Values) => onDone(now.name, now.price, b) },
      ...(other ? [{ branch: other.branch, code: other.code, from: { name: other.name, price: other.price }, to, onDone: (now: Values) => onDone(now.name, now.price, other.branch) }] : []),
    ].filter((c) => differs(c.from)));
    setOpen(false);
  };
  return (
    <div className="flex w-full shrink-0 flex-col gap-2 rounded-xl bg-light/5 p-2">
      <Input size="sm" label="Nombre en ADN" value={newName} onValueChange={(v) => setName(v.toUpperCase())} maxLength={72} endContent={<span className="shrink-0 rounded-md bg-light/10 px-1.5 text-xs">{newPrice ? priceCode(newPrice) : "P"}</span>} classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }} />
      <NumericFormat
        customInput={Input} inputMode="numeric" thousandSeparator="." decimalSeparator="," decimalScale={0} allowNegative={false}
        size="sm" label="Precio de venta" value={newPrice ?? ""} classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
        onValueChange={(v, source) => { if (source.source === "event") setPrice(v.floatValue); }}
      />
      {changed && <p className="text-sm">{full}</p>}
      {also && (
        <Checkbox size="sm" isSelected={along} onValueChange={setAlong} classNames={{ label: "text-sm" }}>
          Cambiar también en {BUSINESS_BRANCH_MAP[also.branch].title}
          <span className="block text-xs text-soft-light">
            Hoy: {also.name} · ${also.price.toLocaleString("es-CO")} · {also.code}
          </span>
        </Checkbox>
      )}
      <p className="text-xs text-soft-light">Se cambia en el ADN {other ? "de las dos tiendas" : `de ${BUSINESS_BRANCH_MAP[b].title}`} en el momento.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="flat" onPress={() => setOpen(false)}>Cancelar</Button>
        <Button size="sm" color="success" isDisabled={!changed} onPress={save}>Cambiar en ADN</Button>
      </div>
    </div>
  );
}
