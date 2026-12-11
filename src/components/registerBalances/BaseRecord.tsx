import { BASE_BILLS, BASE_COP, baseTotal } from "@/utils/cash-base";
import { numberFormatter } from "@/utils/formatters";

// What the cashier said stayed in the drawer overnight. Shifts closed before the counter have none.
export default function BaseRecord({ base }: { base: Record<string, unknown> | undefined }) {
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
    </div>
  );
}
