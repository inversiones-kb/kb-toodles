"use client";

import { bolivaresInWords, HIGH_MOBILE_PAYMENT_BS } from "@/utils/amount";
import { Checkbox } from "@heroui/react";
import clsx from "clsx";

/** False while a very high amount has not been confirmed. `confirmed` is the amount that was ticked. */
export const amountAccepted = (amount: number, confirmed: number | null) => !(amount >= HIGH_MOBILE_PAYMENT_BS) || confirmed === amount;

/** The typed amount, big and in words, with a confirmation when it is unusually high. */
export default function AmountCheck({ amount, confirmed, onConfirm }: { amount: number; confirmed: number | null; onConfirm: (amount: number | null) => void }) {
  if (!(amount > 0)) return null;
  const high = amount >= HIGH_MOBILE_PAYMENT_BS;
  return (
    <div aria-live="polite" className={clsx("w-full rounded-2xl p-3 text-center", high ? "bg-warning/15" : "bg-light/5")}>
      <p className={clsx("text-3xl font-semibold", high && "text-warning")}>Bs {new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2 }).format(amount)}</p>
      <p className="text-sm text-soft-light">{bolivaresInWords(amount)}</p>
      {high && (
        // A new amount needs a new tick: the box only counts for the figure it was ticked on.
        <Checkbox color="warning" className="mt-2" isSelected={confirmed === amount} onValueChange={(on) => onConfirm(on ? amount : null)}>
          <span className="text-sm">Es un monto muy alto. Sí, está correcto.</span>
        </Checkbox>
      )}
    </div>
  );
}
