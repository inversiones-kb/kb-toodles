"use client";

import { asData } from "@/components/orders/InvoiceScan";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import { byCreditor, Currency, Debt, lookalike, money } from "@/utils/debts";
import { caracasDay } from "@/utils/checkout.utils";
import { supplierKey } from "@/utils/orders.utils";
import { Autocomplete, AutocompleteItem, Button, Modal, ModalBody, ModalContent, ModalHeader, Spinner } from "@heroui/react";
import { IconCamera, IconUpload } from "@tabler/icons-react";
import { ChangeEvent, useRef, useState } from "react";
import PaperLink from "./PaperLink";
import PayForm from "./PayForm";
import DebtForm, { INPUT, sendDebt } from "./DebtForm";

type Paper = { kind: "factura" | "pago"; supplier: string; number: string; date: string; currency: Currency; total: number | null; photo: string; photo_url: string };
type Item = { id: number; file: File; paper?: Paper; error?: string; saved?: boolean };

/** Her own papers: each photo is one invoice or one proof of payment, and becomes a debt or a payment on an account. */
export default function ScanPaper({ isOpen, onClose, debts, onSaved }: { isOpen: boolean; onClose: () => void; debts: Debt[]; onSaved: () => Promise<unknown> }) {
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const next = useRef(0);
  const [items, setItems] = useState<Item[]>([]);
  const patch = (id: number, over: Partial<Item>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...over } : i)));

  const read = async ({ id, file }: Item) => {
    patch(id, { error: undefined });
    const d = await asData(file)
      .then((data) => authFetch("/api/debts/scan", { method: "POST", body: JSON.stringify({ file: data }) }))
      .then((r) => r.json())
      .catch(() => null);
    patch(id, d?.success ? { paper: d.paper } : { error: d?.message ?? "No se pudo leer" });
  };
  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const added: Item[] = [...(e.target.files ?? [])].map((file) => ({ id: next.current++, file }));
    e.target.value = "";
    setItems((all) => [...added, ...all]);
    added.forEach(read);
  };

  return (
    <Modal {...SHEET} isOpen={isOpen} onClose={onClose} scrollBehavior="inside">
      <ModalContent>
        <ModalHeader>Escanear papeles</ModalHeader>
        <ModalBody className="pb-5">
          {/* The phone's own camera: autofocus and full resolution, which small print needs. */}
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={add} />
          <input ref={upload} type="file" accept="image/*,application/pdf" multiple hidden onChange={add} />
          <p className="text-xs text-soft-light">Una foto por factura o comprobante. Si la factura tiene varias hojas, la del total.</p>
          <div className="flex shrink-0 gap-2">
            <Button className={`h-12 flex-1 ${MAIN_BUTTON}`} startContent={<IconCamera size={20} />} onPress={() => camera.current?.click()}>
              Tomar foto
            </Button>
            <Button variant="flat" className="h-12 flex-1" startContent={<IconUpload size={20} />} onPress={() => upload.current?.click()}>
              Subir
            </Button>
          </div>
          {items.map((item) => (
            <div key={item.id} className="flex shrink-0 flex-col gap-3 rounded-2xl bg-light/5 p-3">
              {item.saved ? (
                <p className="text-sm text-success">Guardado: {item.paper?.supplier || item.file.name}</p>
              ) : item.paper ? (
                <Card
                  paper={item.paper}
                  debts={debts}
                  onSaved={async () => {
                    patch(item.id, { saved: true });
                    await onSaved();
                  }}
                />
              ) : item.error ? (
                <>
                  <p className="text-sm text-warning">{item.error}</p>
                  <Button variant="flat" onPress={() => read(item)}>
                    Reintentar
                  </Button>
                </>
              ) : (
                <Spinner size="sm" label="Leyendo el papel…" />
              )}
              {!item.saved && (item.paper || item.error) && (
                <Button variant="light" size="sm" onPress={() => setItems((all) => all.filter((i) => i.id !== item.id))}>
                  Descartar
                </Button>
              )}
            </div>
          ))}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

function Card({ paper, debts, onSaved }: { paper: Paper; debts: Debt[]; onSaved: () => Promise<unknown> }) {
  const [kind, setKind] = useState(paper.kind);
  const accounts = byCreditor(debts, caracasDay(new Date())).filter((g) => g.totals.length);
  const [name, setName] = useState(accounts.find((g) => g.key === supplierKey(paper.supplier))?.name ?? "");
  const [pick, setPick] = useState<Currency | null>(null);
  const [busy, setBusy] = useState(false);
  const account = accounts.find((g) => g.name === name);
  const total = account?.totals.find((t) => t.currency === (pick ?? paper.currency)) ?? account?.totals[0];
  const twin = lookalike(debts, { creditor: paper.supplier, number: paper.number, amount: paper.total, currency: paper.currency });

  const pay = async (body: object) => {
    setBusy(true);
    if (await sendDebt("/api/debts/pay", "POST", { creditor: name, currency: total!.currency, photo: paper.photo, ...body })) await onSaved();
    setBusy(false);
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium">{paper.supplier || "Sin nombre"}</p>
        {paper.photo_url && <PaperLink url={paper.photo_url} />}
      </div>
      <div className="flex gap-2">
        {([["factura", "Es una deuda"], ["pago", "Es un abono"]] as const).map(([k, label]) => (
          <Button key={k} size="sm" variant="flat" aria-pressed={k === kind} className={`h-10 flex-1 ${k === kind ? MAIN_BUTTON : ""}`} onPress={() => setKind(k)}>
            {label}
          </Button>
        ))}
      </div>
      {kind === "factura" ? (
        <>
          {twin && (
            <p className="text-xs text-warning">
              Ojo: ya hay una deuda parecida de {twin.creditor}: {twin.concept || "sin concepto"}, {money(twin.amount, twin.currency)}.
            </p>
          )}
          <DebtForm
            initial={{
              creditor: paper.supplier,
              concept: paper.number ? `Factura ${paper.number}` : "",
              amount: paper.total ?? undefined,
              currency: paper.currency,
              date: paper.date,
              photo: paper.photo,
              order_id: null,
              branch: null,
            }}
            onSaved={onSaved}
          />
        </>
      ) : (
        <>
          <Autocomplete
            aria-label="A quién le abonaste"
            label="A quién le abonaste"
            isClearable={false}
            defaultItems={accounts}
            selectedKey={account?.key ?? null}
            onSelectionChange={(key) => setName(accounts.find((g) => g.key === key)?.name ?? "")}
            inputProps={{ classNames: INPUT }}
          >
            {(g) => <AutocompleteItem key={g.key}>{g.name}</AutocompleteItem>}
          </Autocomplete>
          {!account && <p className="text-xs text-soft-light">Solo salen a quienes les debes. Si no está, anota primero su deuda.</p>}
          {account && account.totals.length > 1 && (
            <div className="flex gap-2">
              {account.totals.map((t) => (
                <Button key={t.currency} size="sm" variant="flat" className={`flex-1 ${t === total ? MAIN_BUTTON : ""}`} onPress={() => setPick(t.currency)}>
                  Deuda de {money(t.amount, t.currency)}
                </Button>
              ))}
            </div>
          )}
          {account && total && <PayForm key={`${account.key}-${total.currency}`} owed={total.currency} balance={total.amount} busy={busy} onPay={pay} paper={paper} />}
        </>
      )}
    </>
  );
}
