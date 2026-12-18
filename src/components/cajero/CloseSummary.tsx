import { IconAlertTriangle } from "@tabler/icons-react";
import { BaseStatus } from "@/components/cajero/BaseCounter";
import { baseTotal } from "@/utils/cash-base";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import type { Expense } from "@/validations/expense.validations";
import type { MobilePayment } from "@/validations/mobile_payment.validations";
import type { RegisterBalanceInput } from "@/validations/registerBalance.validations";

const sum = (list: { amount: unknown }[]) => list.reduce((a, x) => a + Number(x.amount), 0);

// Empty lines are highlighted: a forgotten lote or expense looks exactly like that.
function Line({ label, value, empty }: { label: string; value: string; empty: boolean }) {
  return (
    <div className={`flex justify-between gap-4 text-sm ${empty ? "text-warning" : ""}`}>
      <span>{label}</span>
      <span className="font-medium text-right">{empty ? "Nada anotado" : value}</span>
    </div>
  );
}

// The cashier's own figures, read back before closing, plus what does not match ADN.
export default function CloseSummary({
  money,
  expenses,
  mobilePayments,
  warnings,
  isFiscal,
  zReport,
}: {
  money: RegisterBalanceInput["money"];
  expenses: Expense[];
  mobilePayments: MobilePayment[];
  warnings: string[] | null | undefined;
  isFiscal?: boolean;
  zReport?: number | string;
}) {
  const { usd, bs } = money;
  const dollars = Number(usd.cash1) + Number(usd.cash2) + Number(usd.cash3);
  const cash = Number(money.cop.cash);

  return (
    <div className="flex flex-col gap-1.5">
      <BaseStatus total={baseTotal(money.cop.base)} />
      <Line label="Caja" value={isFiscal ? `Fiscal · Reporte Z #${zReport}` : "No fiscal"} empty={Boolean(isFiscal) && !zReport} />
      <Line label="Pesos de las ventas" value={numberFormatter.format(cash)} empty={!cash} />
      <Line label="Dólares" value={`${numberFormatter.format(dollars)} USD`} empty={!dollars} />
      <Line
        label={`Punto (${bs.pos_batches.length} lote${bs.pos_batches.length === 1 ? "" : "s"})`}
        value={`${moneyFormatter.format(sum(bs.pos_batches))} Bs`}
        empty={!sum(bs.pos_batches)}
      />
      <Line
        label={`Pago móvil (${mobilePayments.length})`}
        value={`${moneyFormatter.format(sum(mobilePayments))} Bs`}
        empty={!mobilePayments.length}
      />
      <Line
        label={`Gastos (${expenses.length})`}
        value={numberFormatter.format(sum(expenses))}
        empty={!expenses.length}
      />
      {expenses.map((e) => (
        <div key={e.id} className="flex justify-between gap-4 pl-3 text-xs text-soft-light">
          <span className="truncate">{e.description}</span>
          <span>{numberFormatter.format(e.amount)}</span>
        </div>
      ))}
      <p className="mt-2 text-sm font-medium">¿Falta algún gasto por anotar?</p>

      <div className="mt-2" role="status">
        {warnings === undefined ? (
          <p className="text-sm text-soft-light">Comparando con ADN...</p>
        ) : warnings === null ? (
          <p className="text-sm text-soft-light">No se pudo comparar con ADN. Puedes cerrar igual.</p>
        ) : (
          warnings.map((w) => (
            <p key={w} className="flex gap-2 text-sm text-warning mb-1">
              <IconAlertTriangle size={18} className="shrink-0" />
              {w}
            </p>
          ))
        )}
      </div>
      <p className="text-xs text-soft-light">Después de cerrar no se puede deshacer.</p>
    </div>
  );
}
