"use client";

import BranchLink from "@/components/general/BranchLink";
import { MAIN_BUTTON } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import type { Card, ProposalState } from "@/utils/assistant";
import { money } from "@/utils/debts";
import { Button, Chip } from "@heroui/react";
import { IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

const dayText = (day: string) => day.split("-").reverse().join("/");
const BOX = "flex flex-col gap-2 rounded-2xl border border-light/[0.06] bg-light/[0.05] px-3.5 py-3";
const Link = () => (
  <BranchLink href="/dashboard/deudas" className="flex items-center gap-1 self-start py-1 text-xs text-primary">
    Ver cuentas por pagar <IconChevronRight size={14} />
  </BranchLink>
);

/** What is owed, the figure first; below, quieter, who it is owed to or one account's latest lines. */
export function DebtsCard({ card }: { card: Extract<Card, { type: "deudas" }> }) {
  // The account's own card is named after it; the general one says what the figure is.
  const label = card.lines ? `Le debes a ${card.title}` : "Debes en total";
  return (
    <div className={BOX}>
      <div>
        <p className="text-xs text-soft-light">{card.total.length ? label : card.title}</p>
        {card.total.length ? (
          card.total.map((t) => (
            <p key={t.currency} className="text-3xl font-semibold tabular-nums">
              {money(t.amount, t.currency)}
            </p>
          ))
        ) : (
          <p className="text-lg font-semibold text-success">Nada pendiente</p>
        )}
      </div>
      {!!(card.rows.length || card.lines?.length) && (
        <div className="flex flex-col gap-2 border-t border-light/10 pt-2">
          {card.rows.map((r) => (
            <div key={r.name} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-light/80">{r.name}</span>
                {r.overdue && <Chip size="sm" color="warning" variant="flat">Vencida</Chip>}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{r.totals.map((t) => money(t.amount, t.currency)).join(" · ")}</span>
            </div>
          ))}
          {card.lines?.map((l, i) => (
            <div key={i} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate text-light/80">{l.kind === "payment" ? "Abono" : l.text || "Deuda"}</span>
                <span className="block text-xs text-soft-light">{dayText(l.date)}</span>
              </span>
              <span className={`shrink-0 font-medium tabular-nums ${l.kind === "payment" ? "text-success" : ""}`}>
                {l.kind === "payment" ? "−" : "+"} {money(l.amount, l.currency)}
              </span>
            </div>
          ))}
        </div>
      )}
      <Link />
    </div>
  );
}

/** A debt or a payment the assistant prepared: nothing is written until she taps. */
export function DebtProposal({ card, onChange }: { card: Extract<Card, { type: "deuda" }>; onChange?: (id: string, state: ProposalState) => void }) {
  const [saving, setSaving] = useState(false);
  const payment = card.kind === "abono";

  const save = async (cash = card.cash) => {
    setSaving(true);
    const { creditor, amount, currency, date } = card;
    const body = payment
      ? { creditor, currency, amount, paid: null, date, note: card.concept }
      : { key: card.id, creditor, concept: card.concept, amount, currency, date, due: "", cash, order_id: card.order?.id ?? null, branch: card.order?.branch ?? null, photo: card.order?.photo || undefined };
    const d = await authFetch(payment ? "/api/debts/pay" : "/api/debts", { method: "POST", body: JSON.stringify(body) })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) onChange?.(card.id, { status: "saved" });
    else toast.error(d?.message ?? "No se pudo guardar");
    setSaving(false);
  };

  return (
    <div className={BOX}>
      <p className="text-xs text-soft-light">{payment ? "Abono a" : card.cash ? "Compra de contado a" : "Le debes a"}</p>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-base font-semibold">
          {card.creditor}
          {card.isNew && <span className="text-xs font-normal text-warning"> (cuenta nueva)</span>}
        </p>
        <p className={`shrink-0 text-xl font-semibold ${payment ? "text-success" : ""}`}>
          {payment ? "−" : "+"} {money(card.amount, card.currency)}
        </p>
      </div>
      <p className="text-xs text-soft-light">{[dayText(card.date), card.concept].filter(Boolean).join(" · ")}</p>
      {card.order?.warning && <p className="text-xs text-warning">{card.order.warning}</p>}
      <p className="text-sm">
        {card.order ? "A crédito: debías" : "Debías"} {money(card.before, card.currency)} → quedas en <b>{money(card.after, card.currency)}</b>
      </p>
      {card.status === "saved" ? (
        <>
          <p className="text-sm text-success">Anotado</p>
          <Link />
        </>
      ) : card.status ? (
        <p className="text-sm text-soft-light">Descartado</p>
      ) : (
        <div className="flex gap-2">
          <Button variant="flat" className="h-11" isDisabled={saving || !onChange} onPress={() => onChange?.(card.id, { status: "dismissed" })}>
            Descartar
          </Button>
          {card.order && (
            <Button variant="flat" className="h-11 flex-1" isDisabled={saving || !onChange} onPress={() => save(true)}>
              De contado
            </Button>
          )}
          <Button className={`h-11 flex-1 ${MAIN_BUTTON}`} isLoading={saving} isDisabled={!onChange} onPress={() => save()}>
            {card.order ? "A crédito" : payment ? "Anotar abono" : "Anotar"}
          </Button>
        </div>
      )}
    </div>
  );
}
