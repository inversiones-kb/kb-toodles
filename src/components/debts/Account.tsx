"use client";

import BranchLink from "@/components/general/BranchLink";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import { balanceOf, Currency, Debt, dayOf, ledger, LedgerLine, money, totalsOf } from "@/utils/debts";
import { Button } from "@heroui/react";
import { useState } from "react";
import DebtForm, { sendDebt } from "./DebtForm";
import PaperLink from "./PaperLink";
import PayForm from "./PayForm";

const dayText = (day: string) => day.split("-").reverse().join("/");

/** One creditor as a notebook page: what is owed, two buttons, and everything added and paid. */
export default function Account({ name, debts, onChange }: { name: string; debts: Debt[]; onChange: () => Promise<unknown> }) {
  const [view, setView] = useState<"" | "owe" | "pay">("");
  const [picked, setPicked] = useState<Currency | null>(null);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const totals = totalsOf(debts);
  const owed = totals.find((t) => t.currency === picked) ?? totals[0];

  const done = async () => {
    await onChange();
    setView("");
    setOpen("");
  };
  const pay = async (body: object) => {
    setBusy(true);
    if (await sendDebt("/api/debts/pay", "POST", { creditor: name, currency: owed.currency, ...body })) await done();
    setBusy(false);
  };

  return (
    <>
      <div className="flex shrink-0 flex-col items-center gap-1">
        <p className="text-xs text-soft-light">{totals.length ? "Le debes" : "No le debes nada"}</p>
        {totals.map((t) => (
          <p key={t.currency} className="text-2xl font-semibold">{money(t.amount, t.currency)}</p>
        ))}
      </div>

      {view ? (
        <div className="flex shrink-0 flex-col gap-3">
          {view === "pay" && totals.length > 1 && (
            <div className="flex gap-2">
              {totals.map((t) => (
                <Button key={t.currency} size="sm" variant="flat" className={`flex-1 ${t === owed ? MAIN_BUTTON : ""}`} onPress={() => setPicked(t.currency)}>
                  De {money(t.amount, t.currency)}
                </Button>
              ))}
            </div>
          )}
          {view === "pay" && owed && <PayForm key={owed.currency} owed={owed.currency} balance={owed.amount} busy={busy} onPay={pay} />}
          {view === "owe" && <DebtForm fixed initial={{ creditor: name, currency: owed?.currency ?? debts[0]?.currency }} onSaved={done} />}
          <Button variant="light" size="sm" onPress={() => setView("")}>
            Cancelar
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 gap-2">
          <Button variant="flat" className="h-14 flex-1 text-base" onPress={() => setView("owe")}>
            Le debo más
          </Button>
          <Button className={`h-14 flex-1 text-base ${MAIN_BUTTON}`} isDisabled={!owed} onPress={() => setView("pay")}>
            Le aboné
          </Button>
        </div>
      )}

      <ul className="flex shrink-0 flex-col divide-y divide-light/10">
        {ledger(debts).map((line) => (
          <li key={line.key} className="py-2">
            <button type="button" aria-expanded={open === line.key} onClick={() => setOpen(open === line.key ? "" : line.key)} className="flex w-full cursor-pointer items-center justify-between gap-3 text-left">
              <span className="min-w-0">
                <span className="block truncate text-sm">{line.kind === "payment" ? `Abono${line.text ? ` · ${line.text}` : ""}` : line.text || "Deuda"}</span>
                <span className="text-xs text-soft-light">{dayText(line.date)}{line.debt?.due && balanceOf(line.debt) > 0 ? ` · vence ${dayText(line.debt.due)}` : ""}</span>
              </span>
              <span className={`shrink-0 font-semibold ${line.kind === "payment" ? "text-success" : ""}`}>
                {line.kind === "payment" ? "−" : "+"} {money(line.amount, line.currency)}
              </span>
            </button>
            {open === line.key && <LineActions line={line} onChange={done} />}
          </li>
        ))}
      </ul>
    </>
  );
}

/** What can be done with a line, shown on tapping it: see its paper or order, correct it, erase it. */
function LineActions({ line, onChange }: { line: LedgerLine; onChange: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const debt = line.debt;

  const erase = async () => {
    if (!sure) return setSure(true);
    setBusy(true);
    if (debt) await sendDebt(`/api/debts/${debt.id}`, "PATCH", { action: "delete" });
    else {
      // One payment may be spread over several debts; if one part fails the list shows what is left.
      for (const part of line.parts!) {
        const res = await authFetch(`/api/debts/${part.debt}`, { method: "PATCH", body: JSON.stringify({ action: "unpay", payment_id: part.payment }) }).catch(() => null);
        if (!res?.ok) break;
      }
    }
    await onChange();
    setBusy(false);
  };

  if (editing && debt) {
    return (
      <div className="flex flex-col gap-2 pt-2">
        <DebtForm id={debt.id} initial={{ ...debt, date: dayOf(debt) }} paid={!!debt.payments.length} onSaved={onChange} />
        <Button variant="light" size="sm" onPress={() => setEditing(false)}>
          Cancelar
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
      {line.photo_url && (
        <span className="mr-auto">
          <PaperLink url={line.photo_url} />
        </span>
      )}
      {debt?.order_id && (
        <Button as={BranchLink} href={`/dashboard/pedidos/${debt.order_id}`} size="sm" variant="light">
          Ver pedido
        </Button>
      )}
      {debt && (
        <Button size="sm" variant="light" onPress={() => setEditing(true)}>
          Corregir
        </Button>
      )}
      <Button size="sm" variant="light" color={sure ? "danger" : "default"} isLoading={busy} onPress={erase}>
        {sure ? "Sí, borrar" : "Borrar"}
      </Button>
    </div>
  );
}
