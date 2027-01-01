"use client";

import { Receipt, ReceiptSheets, RECEIPT_CSS } from "@/components/payroll/Receipt";
import { authFetch } from "@/lib/auth-fetch";
import type { Line } from "@/lib/payroll-period";
import { payText, toPay } from "@/utils/pay-explain";
import { quincenaDates } from "@/utils/payroll";
import { Button, Checkbox } from "@heroui/react";
import { IconArrowLeft, IconCopy, IconPrinter } from "@tabler/icons-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

// The receipts of a CLOSED quincena, one sheet per person, made from the saved copy (never recomputed). "Imprimir" prints them all as one long document
// (one receipt per page); the same sheets are printed from a copy placed straight in <body> so the app around them (menus, scrolling boxes) never gets in the way.
// With ?ensayo=1 it reads the rehearsal copy and every sheet says it is a test.

const STORE: Record<string, string> = { "la-fria": "La Fría", colon: "Colón" };
const PRINT_CSS = `${RECEIPT_CSS}
#receipts-print{display:none}
@media print{ body > *:not(#receipts-print){display:none !important} #receipts-print{display:block !important} body{background:#fff !important} }`;

export default function ReceiptsPage() {
  const { branch } = useParams<{ branch: string }>();
  const sp = useSearchParams();
  const [year, month, half] = [Number(sp.get("year")), Number(sp.get("month")), Number(sp.get("half")) as 1 | 2];
  const rehearsal = sp.get("ensayo") === "1";
  // ?vivo=1: the receipts as the numbers stand NOW, before closing (the last day: payments are prepared ahead; today's unfinished days count as usual).
  const live = sp.get("vivo") === "1";
  const [closed, setClosed] = useState<{ at: string; lines: Line[] } | null | undefined>(undefined);
  const [withPaid, setWithPaid] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    authFetch(`/api/payroll/quincena?branch=${branch}&year=${year}&month=${month}&half=${half}${rehearsal ? "&ensayo=1" : ""}`)
      .then((r) => r.json())
      .then((d) => setClosed(d?.success ? (d.closed ?? (live ? { at: "", lines: d.lines as Line[] } : null)) : null))
      .catch(() => setClosed(null));
  }, [branch, year, month, half, rehearsal, live]);

  const dates = quincenaDates(year, month, half);
  const lines = (closed?.lines ?? []).filter((l) => withPaid || !l.left);
  // Last day of the quincena (owner decision 2026-12-31): payments are prepared ahead, so today counts as a normal day of each person's shift, with or without an exit yet.
  // What cannot be printed is a day nobody marked.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" });
  const unmarked = live ? lines.filter((l) => l.unmarked.some((d) => d <= today)) : [];
  const sheets = lines.map((l) => <Receipt key={l.id} l={l} dates={dates} store={STORE[branch] ?? branch} closedAt={closed?.at || undefined} rehearsal={rehearsal} today={live ? new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" }) : undefined} />);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 rounded-3xl bg-layer-2 p-5">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center gap-3">
        <Button as={Link} href={`/${branch}/dashboard/nomina/quincena`} isIconOnly variant="flat" aria-label="Volver a la quincena">
          <IconArrowLeft size={20} />
        </Button>
        <h1 className="text-lg font-semibold">Recibos de la quincena {rehearsal && <span className="text-warning">· ensayo</span>}</h1>
        {closed && (
          <>
            <Button color="primary" isDisabled={unmarked.length > 0} startContent={<IconPrinter size={18} />} onPress={() => window.print()}>
              Imprimir o guardar PDF de todos ({lines.length})
            </Button>
            <Checkbox size="sm" isSelected={withPaid} onValueChange={setWithPaid}>
              Incluir a quienes ya se pagaron al salir
            </Checkbox>
          </>
        )}
      </div>
      {live && closed && unmarked.length > 0 && (
        <p className="rounded-xl bg-danger/15 px-3 py-2 text-sm text-danger">
          Hay días sin marcar, así que no se puede imprimir: {unmarked.map((l) => l.name.split(" ")[0]).join(", ")}. Márcalos en la quincena y vuelve aquí.
        </p>
      )}
      {live && closed && unmarked.length === 0 && (
        <p className="rounded-xl bg-warning/15 px-3 py-2 text-sm text-warning">
          Todos los días están marcados. Hoy cuenta como un día normal del turno de cada persona, haya salido ya o no. Si después cambia algo (alguien falta, se corrige un día), vuelve a imprimir.
        </p>
      )}
      {closed === undefined && <p className="text-sm text-soft-light">Cargando…</p>}
      {closed === null && <p className="text-sm text-soft-light">{rehearsal ? "No hay copia de ensayo: corre el ensayo con --keep." : "Esa quincena todavía no está cerrada: los recibos salen de la quincena cerrada."}</p>}
      {closed && (
        <div className="min-h-0 flex-1 overflow-auto rounded-2xl bg-layer-3 p-3">
          <p className="mb-3 text-sm text-soft-light">En el papel salen 3 recibos por hoja, para cortar y meter en el sobre. Aquí abajo puedes copiar el texto de cada una para enviarlo por mensaje.</p>
          <div className="flex flex-col gap-2">
            {lines.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-3 rounded-xl bg-layer-2 px-3 py-2 text-sm">
                <span className="font-medium">{l.name}</span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{"$" + new Intl.NumberFormat("es-VE").format(toPay(l))}</span>
                  <Button size="sm" variant="flat" startContent={<IconCopy size={16} />} onPress={() => navigator.clipboard.writeText(payText(l, dates[0], dates[dates.length - 1])).then(() => toast.success("Texto copiado"), () => toast.error("No se pudo copiar"))}>
                    Copiar texto
                  </Button>
                </span>
              </div>
            ))}
          </div>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-soft-light">Ver cómo queda el papel (primeros 3)</summary>
            <div className="rc-sheet mt-3 overflow-auto"><ReceiptSheets slips={sheets.slice(0, 3)} /></div>
          </details>
        </div>
      )}
      {mounted && closed && createPortal(<div id="receipts-print" className="rc-sheet"><ReceiptSheets slips={sheets} /></div>, document.body)}
    </div>
  );
}
