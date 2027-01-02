"use client";

import { MAIN_BUTTON } from "@/components/reception/sheet";
import { caracasDay } from "@/utils/checkout.utils";
import { Currency, currencyName, money, r2 } from "@/utils/debts";
import { formatNumber, parseNumber } from "@/utils/number-input";
import { Button, Input } from "@heroui/react";
import { useState } from "react";
import DayInput from "./DayInput";
import { INPUT, More, typed } from "./DebtForm";

/**
 * A payment against `balance`, owed in `owed`, to a creditor. By hand only the amount is asked.
 * Only in the debt's currency for now (owner decision 2027-01-01); the server still takes `paid` in another one.
 */
export default function PayForm({ owed, balance, busy, onPay, paper }: { owed: Currency; balance: number; busy: boolean; onPay: (body: object) => void; /** From a scanned proof. */ paper?: { currency: Currency; total: number | null; date: string } }) {
  const other = !!paper && paper.currency !== owed;
  // A figure in another currency is not carried over: it would be taken as the debt's.
  const [given, setGiven] = useState(other ? "" : formatNumber(paper?.total));
  const [date, setDate] = useState(paper?.date || caracasDay(new Date()));
  const [note, setNote] = useState("");
  const amount = parseNumber(given);
  const over = !!amount && r2(amount) > balance;

  return (
    <div className="flex flex-col gap-3">
      {other && paper.total != null && (
        <p className="text-xs text-warning">
          El papel dice {money(paper.total, paper.currency)}. Escribe cuánto es en {currencyName(owed)}.
        </p>
      )}
      <div className="flex items-center gap-2">
        <Input autoFocus label="Abono" endContent={<span className="self-center text-sm text-soft-light">{currencyName(owed)}</span>} inputMode="decimal" value={given} onValueChange={(v) => setGiven(typed(v, given))} classNames={INPUT} />
        <Button variant="flat" className="h-14 shrink-0" onPress={() => setGiven(formatNumber(balance))}>
          Todo
        </Button>
      </div>
      <More title="Más detalles" hint="Fecha, nota" open={!!paper}>
        <DayInput label="Fecha" max={caracasDay(new Date())} value={date} onChange={setDate} />
        <Input label="Nota (opcional)" value={note} onValueChange={setNote} classNames={INPUT} />
      </More>
      <p className={over ? "text-xs text-warning" : "text-xs text-soft-light"}>
        {over ? `Es más de lo que se debe (${money(balance, owed)})` : amount ? `Quedará en ${money(r2(balance - amount), owed)}` : `Se debe ${money(balance, owed)}`}
      </p>
      <Button
        className={`h-12 ${MAIN_BUTTON}`}
        isLoading={busy}
        isDisabled={!amount || amount <= 0 || over || !date || date > caracasDay(new Date())}
        onPress={() => onPay({ amount, paid: null, date, note })}
      >
        Guardar abono
      </Button>
    </div>
  );
}
