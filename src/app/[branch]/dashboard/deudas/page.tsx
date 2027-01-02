"use client";

import Account from "@/components/debts/Account";
import DebtForm from "@/components/debts/DebtForm";
import ScanPaper from "@/components/debts/ScanPaper";
import CardTitle from "@/components/home/CardTitle";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import { caracasDay } from "@/utils/checkout.utils";
import { balanceOf, byCreditor, Debt, money, totalsOf } from "@/utils/debts";
import { supplierKey } from "@/utils/orders.utils";
import { Button, Chip, Modal, ModalBody, ModalContent, ModalHeader, Spinner } from "@heroui/react";
import { IconCash, IconChevronRight, IconPlus, IconScan } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";

export default function DebtsPage() {
  const [debts, setDebts] = useState<Debt[] | "error" | null>(null);
  const [paidToo, setPaidToo] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);

  // The same for both stores: debts are the company's.
  const load = useCallback(async () => {
    const d = await authFetch("/api/debts")
      .then((r) => r.json())
      .catch(() => null);
    setDebts(d?.success ? d.debts : "error");
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const list = Array.isArray(debts) ? debts : [];
  const groups = byCreditor(list.filter((d) => paidToo || balanceOf(d) > 0), caracasDay(new Date()));
  const open = groups.find((g) => g.key === openKey);
  const totals = totalsOf(list);

  return (
    <main className="flex gap-5 h-full">
      <section className="flex h-full w-full flex-col gap-3 overflow-y-auto rounded-3xl bg-layer-2 p-3">
        <CardTitle Icon={IconCash} title="Cuentas por pagar" />
        {!debts && <Spinner className="pt-8" />}
        {debts === "error" && (
          <Button variant="flat" onPress={load}>
            No se pudo cargar. Reintentar
          </Button>
        )}
        {Array.isArray(debts) && (
          <>
            {!!totals.length && (
              <div className="flex flex-wrap gap-2">
                {totals.map((t) => (
                  <div key={t.currency} className="flex-1 rounded-2xl bg-light/5 p-3">
                    <p className="text-xs text-soft-light">Debes</p>
                    <p className="whitespace-nowrap text-xl font-semibold">{money(t.amount, t.currency)}</p>
                  </div>
                ))}
              </div>
            )}
            {!groups.length && <p className="py-8 text-center text-sm text-soft-light">No hay deudas pendientes.</p>}
            {groups.map((g) => (
              <button key={g.key} type="button" onClick={() => setOpenKey(g.key)} className="flex cursor-pointer items-center gap-2 rounded-2xl bg-light/5 p-3 text-left hover:bg-light/10">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{g.name}</span>
                  <span className="text-xs text-soft-light">{g.debts.length === 1 ? g.debts[0].concept || "1 deuda" : `${g.debts.length} deudas`}</span>
                </span>
                {g.overdue && <Chip size="sm" color="warning" variant="flat">Vencida</Chip>}
                <span className="flex flex-col items-end font-semibold">
                  {g.totals.length ? g.totals.map((t) => <span key={t.currency}>{money(t.amount, t.currency)}</span>) : <span className="text-success">Pagada</span>}
                </span>
                <IconChevronRight size={16} className="text-soft-light" />
              </button>
            ))}
            {list.some((d) => balanceOf(d) <= 0) && (
              <Button variant="light" size="sm" className="shrink-0 self-center" onPress={() => setPaidToo((v) => !v)}>
                {paidToo ? "Ocultar pagadas" : "Ver también las pagadas"}
              </Button>
            )}
            <div className="sticky -bottom-3 -mx-3 -mb-3 mt-auto shrink-0 bg-layer-2 p-3">
              <div className="flex gap-2">
                <Button className={`h-12 flex-1 ${MAIN_BUTTON}`} startContent={<IconScan size={18} className="shrink-0" />} onPress={() => setScanning(true)}>
                  Escanear papel
                </Button>
                <Button variant="flat" className="h-12 flex-1" startContent={<IconPlus size={18} className="shrink-0" />} onPress={() => setAdding(true)}>
                  Nueva deuda
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      <ScanPaper isOpen={scanning} onClose={() => setScanning(false)} debts={list} onSaved={load} />

      <Modal {...SHEET} isOpen={!!open} onClose={() => setOpenKey(null)} scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>{open?.name}</ModalHeader>
          <ModalBody className="pb-5">
            {/* Every line of theirs, paid ones too: the page of the notebook is whole. */}
            {open && <Account key={open.key} name={open.name} debts={list.filter((d) => supplierKey(d.creditor) === open.key)} onChange={load} />}
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal {...SHEET} isOpen={adding} onClose={() => setAdding(false)} scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>Nueva deuda</ModalHeader>
          <ModalBody className="pb-5">
            <DebtForm
              onSaved={async () => {
                await load();
                setAdding(false);
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>
    </main>
  );
}
