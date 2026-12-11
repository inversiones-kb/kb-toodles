import { IconAlertTriangle, IconCircleCheck } from "@tabler/icons-react";
import type { Control } from "react-hook-form";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { BASE_BILLS, BASE_COP, baseStatus, baseTotal } from "@/utils/cash-base";
import { numberFormatter } from "@/utils/formatters";
import type { RegisterBalanceInput } from "@/validations/registerBalance.validations";

export function BaseStatus({ total }: { total: number }) {
  const { ok, text } = baseStatus(total);
  const Icon = ok ? IconCircleCheck : IconAlertTriangle;
  return (
    <p
      role="status"
      className={`flex items-center gap-2 rounded-xl p-3 font-semibold ${
        ok ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
      }`}
    >
      <Icon size={24} className="shrink-0" />
      {text}
    </p>
  );
}

// The cashier counts what stays in the drawer first, so sales money cannot end up in it unnoticed.
export default function BaseCounter({
  control,
  base,
}: {
  control: Control<RegisterBalanceInput>;
  base: Record<string, unknown> | undefined;
}) {
  const total = baseTotal(base);

  return (
    <div className="flex flex-col gap-2 w-full">
      <h3 className="text-lg font-semibold">
        Paso 1: aparta la base de {numberFormatter.format(BASE_COP)}
      </h3>
      <p className="text-sm text-soft-light">
        Es lo que dejas en la caja para mañana. Escribe cuántos billetes dejas de cada uno.
      </p>

      {BASE_BILLS.map((bill) => (
        <div key={bill} className="flex items-center gap-3">
          <span className="w-36 shrink-0">Billetes de {numberFormatter.format(bill)}</span>
          <FormattedNumberInput
            control={control}
            name={`money.cop.base.b${bill}`}
            placeholder="¿Cuántos?"
            aria-label={`Cuántos billetes de ${bill}`}
            decimalScale={0}
            inputMode="numeric"
          />
          <span className="w-20 shrink-0 text-right text-sm text-soft-light">
            {numberFormatter.format(bill * Number(base?.[`b${bill}`] || 0))}
          </span>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <span className="w-36 shrink-0">Monedas</span>
        <FormattedNumberInput
          control={control}
          name="money.cop.base.coins"
          placeholder="¿Cuánta plata en monedas?"
          decimalScale={0}
          inputMode="numeric"
        />
        <span className="w-20 shrink-0" />
      </div>

      <div className="flex justify-between text-lg font-semibold">
        <span>Dejas en caja</span>
        <span>{numberFormatter.format(total)}</span>
      </div>
      <BaseStatus total={total} />
    </div>
  );
}
