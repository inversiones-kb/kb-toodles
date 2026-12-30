"use client";

import { FIELD } from "@/components/orders/fieldStyle";
import { patchInventory } from "@/hooks/useInventory";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { setPriceCode } from "@/utils/product-names";
import { Button, Input } from "@heroui/react";
import { useState } from "react";
import { NumericFormat } from "react-number-format";
import { toast } from "sonner";

const post = async (body: unknown) => {
  const d = await authFetch("/api/assistant/price", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  if (!d.success) throw new Error(d.message);
  return d;
};

type Values = { name: string; price: number };

/** Changes an existing product in ADN now, with "Deshacer" on the notice. `onDone` gets what ADN holds after it. */
export async function changeInAdn(b: BusinessBranch, code: string, from: Values, to: Values, onDone: (now: Values) => void) {
  const done = (now: Values) => {
    patchInventory(b, code, now);
    onDone(now);
  };
  const proposalId = crypto.randomUUID();
  try {
    const d = await post({ action: "edit", proposalId, branch: b, code, from: from.price, fromName: from.name, price: to.price, name: to.name });
    const got = d.outcome[0] as { price: boolean; name: boolean };
    if (!got.price || !got.name) toast.warning("ADN solo tomó una parte del cambio. Revísalo allá.");
    else {
      toast.success("Cambiado en ADN", {
        duration: 10000,
        action: { label: "Deshacer", onClick: () => post({ action: "undo", proposalId }).then(() => { done(from); toast.success("Quedó como antes"); }, (e) => toast.error(e.message)) },
      });
    }
    done({ name: got.name ? to.name : from.name, price: got.price ? to.price : from.price });
    return true;
  } catch (error) {
    toast.error(error instanceof Error && error.message ? error.message : "No se pudo cambiar en ADN");
    return false;
  }
}

/** An existing product's name and sale price, changed in ADN right away (the same confirmed, undoable write as the assistant's). */
export default function AdnEdit({ branch: b, code, name, price, onDone }: { branch: BusinessBranch; code: string; name: string; price: number; onDone: (name: string, price: number) => void }) {
  const [open, setOpen] = useState(false);
  const [newName, setName] = useState(name);
  const [newPrice, setPrice] = useState<number | undefined>(price);
  const [busy, setBusy] = useState(false);
  const clean = newName.trim().toUpperCase();
  const changed = !!newPrice && !!clean && (clean !== name || newPrice !== price);

  if (!open) {
    return (
      <Button size="sm" variant="light" className="self-start" onPress={() => { setName(name); setPrice(price); setOpen(true); }}>
        Cambiar nombre o precio
      </Button>
    );
  }
  const save = async () => {
    setBusy(true);
    if (await changeInAdn(b, code, { name, price }, { name: clean, price: newPrice! }, (now) => onDone(now.name, now.price))) setOpen(false);
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-light/5 p-2">
      <Input size="sm" label="Nombre en ADN" value={newName} onValueChange={setName} maxLength={80} classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }} />
      <NumericFormat
        customInput={Input} inputMode="numeric" thousandSeparator="." decimalSeparator="," decimalScale={0} allowNegative={false}
        size="sm" label="Precio de venta" value={newPrice ?? ""} classNames={{ inputWrapper: FIELD, input: "max-sm:text-base" }}
        // The P in the name follows the price; she can still edit the name.
        onValueChange={(v, source) => { if (source.source !== "event") return; setPrice(v.floatValue); if (v.floatValue) setName(setPriceCode(name, v.floatValue).name); }}
      />
      <p className="text-xs text-soft-light">Se cambia en el ADN de {BUSINESS_BRANCH_MAP[b].title} en el momento.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="flat" isDisabled={busy} onPress={() => setOpen(false)}>Cancelar</Button>
        <Button size="sm" color="success" isDisabled={!changed} isLoading={busy} onPress={save}>Cambiar en ADN</Button>
      </div>
    </div>
  );
}
