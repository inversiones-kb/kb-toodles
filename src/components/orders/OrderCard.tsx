import { IconEyeCheck, IconPackage, IconTag, IconTags, IconTruckDelivery } from "@tabler/icons-react";
import type { ReactNode } from "react";

/**
 * One order looks the same to the admin and to the warehouse employee, who talk about it while looking at their own
 * screens: supplier, what came, how many products, same icon and color per state. Only what both may see lives here.
 */
export const LOOK = {
  review: { Icon: IconEyeCheck, text: "text-amber-400", tile: "bg-amber-400/15 text-amber-400" },
  label: { Icon: IconTag, text: "text-sky-400", tile: "bg-sky-400/15 text-sky-400" },
  stick: { Icon: IconTags, text: "text-orange-300", tile: "bg-orange-300/15 text-orange-300" },
  arrived: { Icon: IconPackage, text: "text-teal-300", tile: "bg-teal-300/15 text-teal-300" },
  sent: { Icon: IconTruckDelivery, text: "text-soft-light", tile: "bg-light/10 text-soft-light" },
} as const;

/** An invoice number (or several) is named as such; anything else the admin typed is shown as written. */
const invoice = (ref: string) =>
  ref && (ref.split(",").every((part) => /^\S*\d\S*$/.test(part.trim())) ? `factura ${ref.replace(/#/g, "")}` : ref);

type Props = { Icon: typeof IconTag; tile: string; supplier: string; what: string; count: number; reference: string; children?: ReactNode };

export default function OrderCard({ Icon, tile, supplier, what, count, reference, children }: Props) {
  return (
    <>
      <span className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tile}`}>
        <Icon size={24} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium leading-tight">{supplier || "Sin proveedor"}</p>
        {what && <p className="truncate pt-0.5 text-sm">{what}</p>}
        <p className="pt-0.5 text-xs text-soft-light">{[`${count} ${count === 1 ? "producto" : "productos"}`, invoice(reference)].filter(Boolean).join(" · ")}</p>
        {children}
      </div>
    </>
  );
}
