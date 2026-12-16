"use client";

import { Button, Popover, PopoverContent, PopoverTrigger, Spinner } from "@heroui/react";
import { where } from "firebase/firestore";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { timeAmPm } from "@/utils/clock";
import { moneyFormatter } from "@/utils/formatters";
import { transformExpense } from "@/utils/normalizers/normalizeExpenses";
import type { Expense } from "@/validations/expense.validations";

// The shift's expenses total in the table; pressing it lists them (looked up only when it opens, so a table of
// many shifts does not run one query per row).
export default function ShiftExpensesPopover({ shiftId, total }: { shiftId: string; total: number }) {
  const label = "$" + moneyFormatter.format(total);
  if (!total) return <span>{label}</span>;
  return (
    <Popover placement="bottom" showArrow>
      <PopoverTrigger>
        <Button size="sm" variant="light" className="min-w-0 h-7 px-2 -mx-2 underline decoration-dotted underline-offset-4">
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <Expenses shiftId={shiftId} total={label} />
      </PopoverContent>
    </Popover>
  );
}

function Expenses({ shiftId, total }: { shiftId: string; total: string }) {
  const { data, isLoading } = useCollectionQuery<Expense>(
    "expenses",
    [where("shift_id", "==", shiftId), where("is_deleted", "==", false)],
    [shiftId],
    transformExpense,
  );
  const rows = [...data].sort((a, b) => +a.created_at - +b.created_at);

  return (
    <div className="w-72 p-2 flex flex-col gap-2">
      <p className="text-sm font-semibold">Gastos del turno</p>
      {isLoading ? (
        <div className="flex justify-center py-3">
          <Spinner size="sm" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-soft-light">No hay gastos registrados en el detalle.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((e) => (
            <li key={e.id} className="flex items-baseline gap-2 text-sm">
              <span className="text-xs text-soft-light tabular-nums whitespace-nowrap">{timeAmPm(e.created_at)}</span>
              <span className="flex-1 min-w-0 truncate">{e.description?.trim() || "Sin concepto"}</span>
              <span className="tabular-nums whitespace-nowrap">
                {e.currency === "COP" ? "$" : e.currency + " "}
                {moneyFormatter.format(e.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{total}</span>
      </div>
    </div>
  );
}
