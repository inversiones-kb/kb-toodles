import { BASE_BILLS, BASE_COP, baseTotal, COUNT_BILLS, countTotal, type BaseCount } from "@/utils/cash-base";
import { numberFormatter } from "@/utils/formatters";

// What the cashier said stayed in the drawer overnight. Shifts closed before the counter have none.
const piecesText = (c: Record<string, unknown>) =>
  [
    ...COUNT_BILLS.filter((b) => Number(c[`b${b}`])).map((b) => `${c[`b${b}`]} de ${numberFormatter.format(b)}`),
    ...(Number(c.coins) ? [`${numberFormatter.format(Number(c.coins))} en monedas`] : []),
  ].join(" · ");

export default function BaseRecord({
  base,
  count,
}: {
  base: Record<string, unknown> | undefined;
  count?: Record<string, unknown>;
}) {
  if (!base) return null;
  const total = baseTotal(base);
  const detail = [
    ...BASE_BILLS.filter((bill) => Number(base[`b${bill}`])).map(
      (bill) => `${base[`b${bill}`]} de ${numberFormatter.format(bill)}`,
    ),
    ...(Number(base.coins) ? [`${numberFormatter.format(Number(base.coins))} en monedas`] : []),
  ].join(" · ");

  return (
    <div className={`text-sm ${total === BASE_COP ? "text-soft-light" : "text-warning"}`}>
      <p>
        Base que dijo dejar: <b>{total ? numberFormatter.format(total) : "no la contó"}</b>
      </p>
      {detail ? <p className="text-xs">{detail}</p> : null}
      {count && countTotal(count as unknown as BaseCount) > 0 ? (
        <p className="mt-1">
          Lo que contó en la gaveta: <b>{numberFormatter.format(countTotal(count as unknown as BaseCount))}</b>
          <span className="block text-xs">{piecesText(count)}</span>
        </p>
      ) : null}
    </div>
  );
}
