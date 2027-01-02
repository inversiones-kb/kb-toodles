"use client";

import { SHEET } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { balanceOf, Debt, money, OrderInvoice } from "@/utils/debts";
import { Button, Modal, ModalBody, ModalContent, ModalHeader, Spinner } from "@heroui/react";
import { IconChevronRight } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import BranchLink from "@/components/general/BranchLink";
import DebtForm from "./DebtForm";


/** "Anotar deuda" from an order: its scanned invoices (one debt each) or an amount by hand, and what is already written. */
export default function OrderDebt({ orderId, supplier, isOpen, onClose }: { orderId: string; supplier: string; isOpen: boolean; onClose: () => void }) {
  const [data, setData] = useState<{ debts: Debt[]; invoices: OrderInvoice[] } | "error" | null>(null);
  const [pick, setPick] = useState<OrderInvoice | "hand" | null>(null);

  const load = useCallback(async () => {
    const d = await authFetch(`/api/debts?order=${orderId}`)
      .then((r) => r.json())
      .catch(() => null);
    setData(d?.success ? d : "error");
  }, [orderId]);

  useEffect(() => {
    if (!isOpen) return;
    setData(null);
    setPick(null);
    load();
  }, [isOpen, load]);

  const loaded = data && data !== "error" ? data : null;
  const open = loaded?.invoices.filter((i) => !loaded.debts.some((d) => d.branch === i.branch)) ?? [];
  // With nothing written and at most one invoice there is nothing to choose: straight to the form.
  const chosen = pick ?? (loaded && !loaded.debts.length && open.length < 2 ? (open[0] ?? "hand") : null);
  const invoice = chosen && chosen !== "hand" ? chosen : null;
  const label = (i: OrderInvoice) => [i.branch && BUSINESS_BRANCH_MAP[i.branch as BusinessBranch].title, i.number && `factura ${i.number}`].filter(Boolean).join(" · ") || "Factura";

  return (
    <Modal {...SHEET} isOpen={isOpen} onClose={onClose} scrollBehavior="inside">
      <ModalContent>
        <ModalHeader>Deuda de este pedido</ModalHeader>
        <ModalBody className="pb-5">
          {!data && <Spinner className="py-6" />}
          {data === "error" && (
            <Button variant="flat" onPress={load}>
              No se pudo cargar. Reintentar
            </Button>
          )}
          {loaded && (
            <>
              {loaded.debts.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 rounded-2xl bg-light/5 p-3 text-sm">
                  <span className="min-w-0 truncate">Ya anotada: {d.concept || d.creditor}</span>
                  <span className="shrink-0 font-semibold">{balanceOf(d) > 0 ? `debes ${money(balanceOf(d), d.currency)}` : "pagada"}</span>
                </div>
              ))}
              {!!loaded.debts.length && (
                <Button as={BranchLink} href="/dashboard/deudas" variant="light" size="sm" endContent={<IconChevronRight size={16} />}>
                  Ver en Cuentas por pagar
                </Button>
              )}
              {chosen ? (
                <>
                  {invoice && (
                    <p className="text-xs text-soft-light">
                      Total de la {label(invoice).toLowerCase()}: {money(invoice.amount, invoice.currency)}
                      {invoice.differs && `. Revisa con el papel: dice ${money(invoice.written, invoice.currency)} y las filas suman ${money(invoice.sum, invoice.currency)}`}
                    </p>
                  )}
                  <DebtForm
                    key={invoice?.branch ?? "hand"}
                    initial={{
                      creditor: supplier,
                      concept: invoice?.number ? `Factura ${invoice.number}` : "Pedido",
                      amount: invoice?.amount,
                      date: invoice?.date,
                      currency: invoice?.currency,
                      order_id: orderId,
                      branch: invoice?.branch ?? null,
                      photo: invoice?.photo || undefined,
                    }}
                    onSaved={() => {
                      setPick(null);
                      load();
                    }}
                  />
                </>
              ) : (
                <>
                  {open.map((i) => (
                    <Button key={i.branch} variant="flat" className="h-12 justify-between" onPress={() => setPick(i)}>
                      <span>Anotar {label(i)}</span>
                      <b>{money(i.amount, i.currency)}</b>
                    </Button>
                  ))}
                  <Button variant="light" onPress={() => setPick("hand")}>
                    Anotar otro monto a mano
                  </Button>
                </>
              )}
            </>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
