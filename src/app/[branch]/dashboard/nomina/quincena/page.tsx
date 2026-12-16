"use client";

import CardTitle from "@/components/home/CardTitle";
import { authFetch } from "@/lib/auth-fetch";
import type { Line } from "@/lib/payroll-period";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { SHIFT_MAP, type Shift } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { Button, Chip, Input } from "@heroui/react";
import { IconReportMoney } from "@tabler/icons-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// The quincena of the store, day by day, ready to pay: base minus unpaid absences, plus busy-season rest days, bonuses and deductions.
// Closing it saves the amounts as they are; it is not possible while there are days nobody marked.

type Answer = { lines: Line[]; noSalary: string[]; closed: { at: string; total: number; lines: Line[] } | null };
const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);
const short = (date: string) => date.slice(5).split("-").reverse().join("/");
const TYPE: Record<string, string> = { INCIDENT: "Incidente", PRAISE: "Exaltación", BONUS: "Bono", DEDUCTION: "Descuento" };

function Row({ l, branch, month }: { l: Line; branch: string; month: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
      <button type="button" className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-left" onClick={() => setOpen((v) => !v)}>
        <p className="font-medium">{l.name}</p>
        <span className="text-xs text-soft-light">{SHIFT_MAP[l.shift as Shift]?.title}</span>
        {l.unmarked.length > 0 && (
          <Chip size="sm" color="warning" variant="flat">
            {l.unmarked.length} sin marcar
          </Chip>
        )}
        <span className="ml-auto text-lg font-semibold tabular-nums">{money(l.net)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-1 text-sm">
          <p className="text-soft-light">
            Sueldo {money(l.salary)} al mes · día {money(l.dayValue)} · base de la quincena {money(l.base)}
          </p>
          {l.absences.map((a) => (
            <p key={a.date} className={a.justified && a.paid ? "text-soft-light" : "text-error"}>
              Falta {short(a.date)} · {a.justified ? (a.paid ? "justificada, pagada" : "justificada, sin pago") : "sin justificar"}
              {!(a.justified && a.paid) && ` · −${money(l.dayValue)}`}
            </p>
          ))}
          {(l.partials ?? []).map((x) => (
            <p key={x.date} className="text-soft-light">
              Turno {SHIFT_MAP[x.shift as Shift]?.title?.toLowerCase()} {short(x.date)} · {money(x.value)} ese día en lugar de {money(l.dayValue)}
            </p>
          ))}
          {l.extras.map((d) => (
            <p key={d} className="text-success">
              Trabajó su descanso {short(d)} · +{money(l.dayValue)}
            </p>
          ))}
          {l.events.map((e, i) => (
            <p key={i} className="text-soft-light">
              {TYPE[e.type]} {short(e.date)}
              {e.amount > 0 && ` · ${e.type === "DEDUCTION" ? "−" : "+"}${money(e.amount)}`} · {e.note}
            </p>
          ))}
          {l.unmarked.length > 0 && (
            <p className="text-warning">
              Días sin marcar: {l.unmarked.map(short).join(", ")} ·{" "}
              <Link className="underline" href={`/${branch}/dashboard/nomina/dia?date=${l.unmarked[0]}`}>
                marcarlos
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function QuincenaPage() {
  const branch = useParams().branch as BusinessBranch;
  const today = caracasDay(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [half, setHalf] = useState<1 | 2>(Number(today.slice(8)) <= 15 ? 1 : 2);
  const [data, setData] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const qs = `branch=${branch}&year=${month.slice(0, 4)}&month=${Number(month.slice(5))}&half=${half}`;

  const load = useCallback(async () => {
    const res = await authFetch("/api/payroll/quincena?" + qs);
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.success) return toast.error("No se pudo cargar la quincena");
    setData(d);
  }, [qs]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const act = async (method: "POST" | "DELETE") => {
    if (!confirm(method === "POST" ? "¿Cerrar la quincena? Los montos quedan guardados como están." : "¿Reabrir la quincena para corregirla?")) return;
    setBusy(true);
    const res = await authFetch("/api/payroll/quincena?" + qs, { method });
    const d = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(d?.message ?? "No se pudo");
    toast.success(method === "POST" ? "Quincena cerrada" : "Quincena reabierta");
    load();
  };

  const lines = data?.closed?.lines ?? data?.lines ?? [];
  const total = lines.reduce((s, l) => s + l.net, 0);
  const pending = lines.reduce((s, l) => s + l.unmarked.length, 0);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5">
      <CardTitle Icon={IconReportMoney} title="Nómina · quincena" />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="month" size="sm" className="max-w-44" value={month} onValueChange={setMonth} />
        <Button size="sm" variant={half === 1 ? "solid" : "flat"} onPress={() => setHalf(1)}>
          Del 1 al 15
        </Button>
        <Button size="sm" variant={half === 2 ? "solid" : "flat"} onPress={() => setHalf(2)}>
          Del 16 al fin de mes
        </Button>
      </div>

      {data === null && <p className="text-sm text-soft-light">Cargando…</p>}
      {data?.closed && (
        <p className="rounded-2xl bg-success/10 p-3 text-sm text-success">Cerrada el {new Date(data.closed.at).toLocaleDateString("es-VE")}: los montos son los de ese día.</p>
      )}
      {lines.map((l) => (
        <Row key={l.id} l={l} branch={branch} month={month} />
      ))}
      {data && !lines.length && <p className="text-sm text-soft-light">No hay empleados activos con sueldo en esta tienda.</p>}
      {!!data?.noSalary.length && <p className="text-sm text-warning">Sin sueldo (no entran): {data.noSalary.join(", ")}. Ponles el sueldo en Sueldos.</p>}

      {data && lines.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-light/10 pt-3">
          <p className="text-lg font-semibold tabular-nums">Total {money(total)}</p>
          {data.closed ? (
            <Button size="sm" variant="flat" isLoading={busy} onPress={() => act("DELETE")}>
              Reabrir para corregir
            </Button>
          ) : (
            <Button size="sm" color="primary" isLoading={busy} isDisabled={pending > 0} onPress={() => act("POST")}>
              Cerrar quincena
            </Button>
          )}
          {!data.closed && pending > 0 && <p className="text-xs text-warning">Faltan {pending} días por marcar antes de cerrar.</p>}
        </div>
      )}
    </div>
  );
}
