import { Chip } from "@heroui/react";
import { moneyFormatter } from "@/utils/formatters";

export type PuntoDay = { shifts: number; own: number; adn: number; diff: number; waiting?: boolean };

// The terminal closes one batch per register per day and the last cashier registers all of it, so the
// punto only means something for the whole register-day (see dayPunto in utils/reconciliation.utils).
export default function PuntoDayChip({ day, compact = false }: { day: PuntoDay; compact?: boolean }) {
  const bs = (n: number) => `Bs ${moneyFormatter.format(n)}`;
  const waitingText = `Punto: el lote es de la caja en el día (${day.shifts} turnos) y aún falta un turno por cerrar o revisar.`;
  // Compact (lists): a quiet one-liner under the cashier, so the amount stays the main thing.
  if (compact)
    return (
      <Chip size="sm" variant="flat" className="h-auto max-w-full bg-light/10 text-[11px] text-soft-light [&>span]:whitespace-normal">
        {day.waiting ? waitingText : `Punto: lote de la caja en el día (${day.shifts} turnos)`}
      </Chip>
    );
  return (
    <Chip color="warning" variant="flat" size="sm" className="h-auto max-w-full py-1 [&>span]:whitespace-normal">
      {day.waiting ? (
        waitingText
      ) : (
        <>
      Solo el punto: los lotes son de la caja en el día completo ({day.shifts} turnos). Su descuadre es de la caja y
      de todos sus cajeros, no solo de quien lo registró. Día: cajeros {bs(day.own)} · sistema {bs(day.adn)} ·
      diferencia {bs(day.diff)}
        </>
      )}
    </Chip>
  );
}
