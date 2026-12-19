import { useEffect } from "react";
import { Checkbox } from "@heroui/react";
import { IconChevronDown, IconCircleCheck } from "@tabler/icons-react";
import type { Control, UseFormSetValue } from "react-hook-form";
import { BaseStatus } from "@/components/cajero/BaseCounter";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { BASE_COP, baseStatus, baseTotal, COUNT_BILLS, countTotal, planBase, type BaseCount } from "@/utils/cash-base";
import { numberFormatter } from "@/utils/formatters";
import type { RegisterBalanceInput } from "@/validations/registerBalance.validations";

const n = (v: unknown) => Number(v || 0);

const toCount = (c: Record<string, unknown> = {}): BaseCount => ({
  b2000: n(c.b2000), b5000: n(c.b5000), b10000: n(c.b10000), b20000: n(c.b20000),
  b50000: n(c.b50000), b100000: n(c.b100000), coins: n(c.coins),
});

// One line per kind. Hierarchy: how many (big, colored) > "billetes de" (small, muted) > which bill (bold).
type Piece = { qty: number; label: string; of: string };
function pieceLines(c: BaseCount): Piece[] {
  const lines: Piece[] = COUNT_BILLS.filter((b) => n(c[`b${b}` as keyof BaseCount]) > 0).map((b) => ({
    qty: n(c[`b${b}` as keyof BaseCount]),
    label: "billetes de",
    of: numberFormatter.format(b),
  }));
  if (c.coins > 0) lines.push({ qty: c.coins, label: "en", of: "monedas" });
  return lines;
}

function PieceLine({ piece, big }: { piece: Piece; big?: boolean }) {
  return (
    <li className="flex items-baseline gap-2">
      <span className={`font-bold text-success ${big ? "text-3xl" : "text-xl"}`}>{numberFormatter.format(piece.qty)}</span>
      <span className="text-xs uppercase tracking-wide text-soft-light">{piece.label}</span>
      <span className={`font-semibold ${big ? "text-xl" : "text-base"}`}>{piece.of}</span>
    </li>
  );
}

// The cashier only says how many pieces she has of each kind; the system adds them up, says what goes back
// to the drawer so the base is exactly BASE_COP, and what is left is the sales cash.
export default function CashCounter({
  control,
  setValue,
  count,
}: {
  control: Control<RegisterBalanceInput>;
  setValue: UseFormSetValue<RegisterBalanceInput>;
  count: Record<string, unknown> | undefined;
}) {
  const have = toCount(count);
  const plan = planBase(have);
  const total = countTotal(have);
  const key = JSON.stringify(have);

  useEffect(() => {
    setValue("money.cop.base", plan.keep);
    setValue("money.cop.cash", total - baseTotal(plan.keep));
  }, [key]);

  return (
    <div className="flex flex-col gap-3 w-full">
      <div>
        <h3 className="text-lg font-semibold">Saca todo el efectivo y cuéntalo</h3>
        <p className="text-sm text-soft-light">Escribe cuántas piezas tienes de cada una. No sumes: el sistema suma por ti.</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {COUNT_BILLS.map((bill) => (
          <div key={bill} className="flex flex-col gap-1 rounded-xl bg-layer-2 p-2">
            <span className="text-sm font-semibold">Billetes de {numberFormatter.format(bill)}</span>
            <FormattedNumberInput
              control={control}
              name={`money.cop.count.b${bill}`}
              placeholder="0"
              aria-label={`Cuántos billetes de ${bill}`}
              decimalScale={0}
              inputMode="numeric"
              classNames={{ base: "w-full", inputWrapper: "h-10" }}
            />
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 rounded-xl bg-layer-2 p-2">
        <span className="shrink-0 text-sm font-semibold">Monedas (total en pesos)</span>
        <FormattedNumberInput
          control={control}
          name="money.cop.count.coins"
          placeholder="0"
          aria-label="Total de monedas en pesos"
          decimalScale={0}
          inputMode="numeric"
          classNames={{ base: "w-full", inputWrapper: "h-10" }}
        />
      </div>
    </div>
  );
}

// Step 2: what goes back to the drawer and what is the sale. Reads the same count; writes nothing.
export function BasePlan({
  count,
  placed,
  onPlaced,
}: {
  count: Record<string, unknown> | undefined;
  placed: boolean;
  onPlaced: (value: boolean) => void;
}) {
  const have = toCount(count);
  const plan = planBase(have);
  if (countTotal(have) === 0)
    return <p className="rounded-xl bg-warning/15 p-3 font-semibold text-warning">Primero cuenta el efectivo en el paso anterior.</p>;
  const ok = baseStatus(baseTotal(plan.keep)).ok;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Devuelve a la gaveta {numberFormatter.format(BASE_COP)}</h3>
          <p className="text-sm text-soft-light">Separa las piezas así. No cambies nada.</p>
        </div>
        {ok && (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-sm font-semibold text-success">
            <IconCircleCheck size={16} /> Base lista
          </span>
        )}
      </div>
      {!ok && <BaseStatus total={baseTotal(plan.keep)} />}
      {n(plan.keep.b100000) > 0 && (
        <p className="rounded-xl bg-primary/15 p-3 text-sm font-semibold">
          Hoy la base lleva 1 billete de 100.000, porque con piezas más pequeñas no alcanzaba. Déjalo en la gaveta con lo demás: así queda exacta.
        </p>
      )}
      <div className="rounded-xl bg-success/15 p-4">
        <p className="mb-2 font-semibold">Déjalos en la gaveta</p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 max-sm:grid-cols-1">
          {pieceLines(plan.keep).map((l) => (
            <PieceLine key={l.of} piece={l} big />
          ))}
        </ul>
        <div className="mt-4 rounded-xl bg-black/30 p-3">
          <Checkbox
            size="lg"
            color="success"
            isSelected={placed}
            onValueChange={onPlaced}
            classNames={{ base: "max-w-full w-full", wrapper: "before:border-2 before:border-white/80", label: "font-semibold text-light" }}
          >
            Ya devolví estas piezas a la gaveta
          </Checkbox>
        </div>
      </div>
      <details className="group rounded-xl bg-layer-2">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl p-3 font-semibold active:bg-layer-3 [&::-webkit-details-marker]:hidden">
          Todo lo demás va a la bolsa de la venta.
          <IconChevronDown size={22} className="shrink-0 text-soft-light transition-transform group-open:rotate-180" />
        </summary>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 pb-3 max-sm:grid-cols-1">
          {pieceLines(plan.sale).map((l) => (
            <PieceLine key={l.of} piece={l} big />
          ))}
        </ul>
      </details>
    </div>
  );
}
