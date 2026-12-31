"use client";

import { changeAllInAdn } from "@/components/orders/AdnEdit";
import { Amount, AMOUNT_FIELD } from "@/components/orders/LineData";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { linkedTo } from "@/utils/link-index";
import { bareName, priceCode } from "@/utils/product-names";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { Button, Input, Modal, ModalContent } from "@heroui/react";
import { IconArrowRight, IconCheck } from "@tabler/icons-react";
import { useState } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

type Now = { branch: BusinessBranch; code: string; name: string; price: number; stock: number };

/** The same product under different names or prices in the two stores: shown only then, to even them out in ADN. */
export default function NameSync({ line: l, branch: b, twin, onChanged, className = "" }: { className?: string; line: OrderLine; branch: BusinessBranch; /** The other store's code, when the screen already knows it. */ twin?: string; onChanged?: () => void }) {
  const links = useProductLinks();
  const inventories = { "la-fria": useInventory("la-fria").snapshot, colon: useInventory("colon").snapshot };
  // What was just changed, over the inventory loaded before.
  const [changed, setChanged] = useState<Partial<Record<BusinessBranch, { name: string; price: number }>>>({});
  const [open, setOpen] = useState(false);
  const own = l.links[b]?.code;
  const both: Now[] = BUSINESS_BRANCHES.flatMap((x) => {
    // The confirmed relation says which is the same product; a row's own choice for the other store only when nobody decided.
    const confirmed = x !== b && own && links ? linkedTo(links, b, own, x) : undefined;
    const code = x === b ? own : (twin ?? (confirmed !== undefined ? confirmed : l.links[x]?.code));
    const p = code ? inventories[x]?.products.find((y) => y.code === code) : null;
    return p ? [{ branch: x, code: p.code, name: p.name, price: p.price, stock: p.stock, ...changed[x] }] : [];
  });
  if (both.length < 2 || (bareName(both[0].name) === bareName(both[1].name) && both[0].price === both[1].price)) return null;

  return (
    <>
      <Button size="sm" variant="light" className={`self-start justify-self-start text-warning ${className}`} onPress={() => setOpen(true)}>
        {bareName(both[0].name) === bareName(both[1].name) ? "Precio distinto en las tiendas" : "Nombre distinto en las tiendas"}
      </Button>
      {open && (
        <Sheet
          both={both}
          onClose={() => setOpen(false)}
          onDone={(x, now) => {
            setChanged((all) => ({ ...all, [x]: now }));
            onChanged?.();
            const store = useOrderStore.getState();
            const line = store.order?.lines.find((y) => y.id === l.id);
            const link = line?.links[x];
            if (line && link) store.patchLine(line.id, { links: { ...line.links, [x]: { ...link, name: now.name } } });
          }}
        />
      )}
    </>
  );
}

function Sheet({ both, onDone, onClose }: { both: Now[]; onDone: (b: BusinessBranch, now: { name: string; price: number }) => void; onClose: () => void }) {
  // Both start from La Fría: her rule for a product sold in the two stores.
  const [name, setName] = useState(bareName(both[0].name));
  const [price, setPrice] = useState(String(both[0].price));
  const [busy, setBusy] = useState(false);
  const sale = Number(price);
  const full = sale > 0 && name.trim() ? `${bareName(name)} ${priceCode(sale)}` : "";
  const todo = full ? both.filter((p) => p.name !== full || p.price !== sale) : [];
  // Nothing in common: the code may have been reused for another product.
  const unrelated = !bareName(both[0].name).split(" ").some((w) => w.length > 2 && bareName(both[1].name).split(" ").includes(w));

  const save = async () => {
    setBusy(true);
    const all = await changeAllInAdn(todo.map((p) => ({ branch: p.branch, code: p.code, from: { name: p.name, price: p.price }, to: { name: full, price: sale }, onDone: (now: { name: string; price: number }) => onDone(p.branch, now) })));
    setBusy(false);
    if (all) onClose();
  };

  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="max-h-[90dvh] gap-3 overflow-y-auto p-4">
        <p className="pr-8 text-base">Igualar en las dos tiendas</p>
        {unrelated && <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">Los nombres no se parecen. Revisa que sea el mismo producto antes de cambiarlo.</p>}
        <div className="grid grid-cols-2 gap-2">
          {both.map((p) => (
            <Button key={p.branch} variant="flat" className="h-auto whitespace-normal py-2 text-xs" onPress={() => setName(bareName(p.name))}>
              Usar el de {BUSINESS_BRANCH_MAP[p.branch].title}
            </Button>
          ))}
        </div>
        <Input
          label="Nombre"
          value={name}
          onValueChange={(v) => setName(v.toUpperCase())}
          maxLength={72}
          endContent={<span className="shrink-0 rounded-lg bg-light/10 px-2 text-sm">{sale > 0 ? priceCode(sale) : "P"}</span>}
          description="La P va siempre al final y sale del precio."
          classNames={{ inputWrapper: AMOUNT_FIELD, input: "max-sm:text-base" }}
        />
        <Amount valueIsNumericString label="Precio de venta en las dos" startContent="$" value={price} onValueChange={(v) => setPrice(v.value)} classNames={{ inputWrapper: AMOUNT_FIELD }} />
        {both.map((p) => {
          const changes = todo.includes(p);
          const to = sale > 0 ? sale : p.price;
          const diff = to - p.price;
          // Said at a glance: which store changes, what its price was and what it becomes.
          return (
            <div key={p.branch} className={`rounded-xl px-3 py-2 ${changes ? "bg-warning/10 ring-1 ring-warning/50" : "bg-success/10"}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{BUSINESS_BRANCH_MAP[p.branch].title}</p>
                <span className={`flex items-center gap-1 text-xs font-semibold ${changes ? "text-warning" : "text-success"}`}>
                  {!changes && <IconCheck size={14} />}
                  {!changes ? "No cambia" : !diff ? "Cambia el nombre" : `${diff > 0 ? "Sube" : "Baja"} $${money.format(Math.abs(diff))}`}
                </span>
              </div>
              <div className="flex items-center gap-2 py-1 tabular-nums">
                {changes && !!diff && (
                  <>
                    <span className="text-base text-soft-light line-through">${money.format(p.price)}</span>
                    <IconArrowRight size={18} className="shrink-0 text-warning" />
                  </>
                )}
                <span className="text-2xl font-semibold">${money.format(to)}</span>
              </div>
              {changes && !!full && p.name !== full && <p className="text-xs text-soft-light line-through">{p.name}</p>}
              <p className="text-sm">{full || p.name}</p>
              <p className="text-xs text-soft-light">
                {p.code} · existencia {money.format(p.stock)}
              </p>
            </div>
          );
        })}
        <Button className={`h-12 shrink-0 ${MAIN_BUTTON}`} isDisabled={!todo.length} isLoading={busy} onPress={save}>
          {!todo.length ? "Ya quedan iguales" : todo.length === 2 ? "Cambiar en ADN en las dos tiendas" : `Cambiar en ADN en ${BUSINESS_BRANCH_MAP[todo[0].branch].title}`}
        </Button>
      </ModalContent>
    </Modal>
  );
}
