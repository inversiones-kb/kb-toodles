"use client";

import CardTitle from "@/components/home/CardTitle";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { authFetch } from "@/lib/auth-fetch";
import type { Attendance } from "@/lib/attendance";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { SHIFT_MAP, type Shift } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { hoursMinutes, LATE_TOLERANCE_MIN } from "@/utils/payroll";
import { Button, Chip, Input, Select, SelectItem, Switch } from "@heroui/react";
import { IconHours24 } from "@tabler/icons-react";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// The notebook, on screen: for each person of the store, what the attendance post recorded that day and what the admin decides
// (present, absence with or without justification, rest). An absence is unjustified, and takes the day off the pay, unless justified here.

type Event = { id: string; type: "INCIDENT" | "PRAISE" | "BONUS" | "DEDUCTION"; amount: number; note: string };
type Person = { id: string; name: string; shift: Shift; pending: boolean; day: Attendance | null; events: Event[] };
const EVENT_TYPES: Record<Event["type"], string> = { INCIDENT: "Incidente", PRAISE: "Exaltación", BONUS: "Bono", DEDUCTION: "Descuento" };
const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

const STATUS: Record<Attendance["status"], string> = { PRESENT: "Presente", ABSENT: "Falta", REST: "Descanso", WORKED_REST: "Trabajó su descanso" };

type Fix = { arrival: string; cash_in: string; leave: string; cash_out: string; expenses: { amount: string; concept: string }[] };

// Fixes what the person wrote at the post, or records a day they forgot. The old values stay in the record (who changed it and when).
function CorrectForm({ p, date, branch, onDone }: { p: Person; date: string; branch: BusinessBranch; onDone: () => void }) {
  const d = p.day;
  const [f, setF] = useState<Fix>({
    arrival: d?.arrival ?? "",
    cash_in: d?.cash_in != null ? String(d.cash_in) : "",
    leave: d?.leave ?? "",
    cash_out: d?.cash_out != null ? String(d.cash_out) : "",
    expenses: (d?.expenses ?? []).map((e) => ({ amount: String(e.amount), concept: e.concept })),
  });
  const setExpense = (i: number, patch: Partial<Fix["expenses"][number]>) => setF({ ...f, expenses: f.expenses.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const save = async () => {
    const correct: Record<string, unknown> = {};
    if (f.arrival) correct.arrival = f.arrival;
    if (f.cash_in !== "") correct.cash_in = Number(f.cash_in);
    if (f.leave) correct.leave = f.leave;
    if (f.cash_out !== "") correct.cash_out = Number(f.cash_out);
    correct.expenses = f.expenses.filter((e) => e.amount).map((e) => ({ amount: Number(e.amount), concept: e.concept }));
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, correct }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) return toast.error(data?.message ?? "No se pudo corregir");
    onDone();
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-layer-2 p-3">
      <div className="grid grid-cols-2 gap-2">
        <Input size="sm" type="time" label="Hora de llegada" value={f.arrival} onValueChange={(v) => setF({ ...f, arrival: v })} />
        <MoneyInput size="sm" label="Llegó con (pesos)" value={f.cash_in} onValueChange={(v) => setF({ ...f, cash_in: v })} />
        <Input size="sm" type="time" label="Hora de salida" value={f.leave} onValueChange={(v) => setF({ ...f, leave: v })} />
        <MoneyInput size="sm" label="Salió con (pesos)" value={f.cash_out} onValueChange={(v) => setF({ ...f, cash_out: v })} />
      </div>
      {f.expenses.map((e, i) => (
        <div key={i} className="flex items-center gap-2">
          <MoneyInput size="sm" label="Gasto" value={e.amount} onValueChange={(v) => setExpense(i, { amount: v })} />
          <Input size="sm" label="Concepto" value={e.concept} maxLength={80} onValueChange={(v) => setExpense(i, { concept: v })} />
          <button type="button" className="cursor-pointer text-xs text-soft-light underline" onClick={() => setF({ ...f, expenses: f.expenses.filter((_, j) => j !== i) })}>
            quitar
          </button>
        </div>
      ))}
      <Button size="sm" variant="light" className="self-start" onPress={() => setF({ ...f, expenses: [...f.expenses, { amount: "", concept: "" }] })}>
        + Gasto
      </Button>
      <div className="flex gap-2">
        <Button size="sm" color="primary" isDisabled={!f.arrival || f.cash_in === ""} onPress={save}>
          Guardar corrección
        </Button>
        <Button size="sm" variant="light" onPress={onDone}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

function PersonRow({ p, date, branch, onSaved }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void }) {
  const d = p.day;
  const [absence, setAbsence] = useState(false);
  const [justified, setJustified] = useState(!!d?.justified);
  const [paid, setPaid] = useState(!!d?.paid);
  const [note, setNote] = useState(d?.note ?? "");

  const mark = async (status: Attendance["status"], extra: object = {}) => {
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, status, note, ...extra }) });
    if (!res.ok) return toast.error("No se pudo guardar");
    setAbsence(false);
    onSaved();
  };
  const [fixing, setFixing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<Event["type"]>("INCIDENT");
  const [amount, setAmount] = useState("");
  const [eventNote, setEventNote] = useState("");
  const addEvent = async () => {
    const res = await authFetch("/api/payroll/events", { method: "POST", body: JSON.stringify({ employee_id: p.id, branch, date, type, amount: Number(amount) || undefined, note: eventNote }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) return toast.error(data?.message ?? "No se pudo anotar");
    setAdding(false);
    setAmount("");
    setEventNote("");
    onSaved();
  };
  const removeEvent = async (id: string) => {
    if (!confirm("¿Quitar esta anotación?")) return;
    await authFetch("/api/payroll/events?id=" + id, { method: "DELETE" });
    onSaved();
  };
  const review = async () => {
    await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, date, cash_reviewed: !d?.cash_reviewed }) });
    onSaved();
  };
  const late = (d?.late_min ?? 0) > LATE_TOLERANCE_MIN;
  const noMatch = d?.cash_diff != null && d.cash_diff !== 0;

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{p.name}</p>
        <span className="text-xs text-soft-light">{SHIFT_MAP[p.shift]?.title}</span>
        {p.pending && (
          <Chip size="sm" color="warning" variant="flat">
            Por aprobar
          </Chip>
        )}
        {d ? (
          <Chip size="sm" variant="flat" color={d.status === "ABSENT" && !d.justified ? "danger" : d.status === "ABSENT" ? "warning" : "success"}>
            {STATUS[d.status]}
            {d.status === "ABSENT" && d.justified && (d.paid ? " justificada, pagada" : " justificada, sin pago")}
          </Chip>
        ) : (
          <Chip size="sm" variant="flat">
            Sin marcar
          </Chip>
        )}
      </div>

      {d?.in_at && (
        <div className="flex flex-col gap-0.5 text-sm">
          <p>
            Llegó {d.arrival}
            {late && <span className="text-warning"> · {hoursMinutes(d.late_min!)} tarde</span>}
            {d.leave ? ` · salió ${d.leave}` : " · aún no ha salido"}
          </p>
          <p className="text-soft-light">
            Llegó con {money(d.cash_in ?? 0)}
            {(d.expenses ?? []).length > 0 && ` · gastos: ${(d.expenses ?? []).map((e) => `${money(e.amount)} (${e.concept})`).join(", ")}`}
            {d.cash_out != null && ` · salió con ${money(d.cash_out)}`}
          </p>
          {noMatch && (
            <div className="flex flex-wrap items-center gap-2">
              <p className={d.cash_reviewed ? "text-soft-light" : "text-error"}>No cuadra: {d.cash_diff! > 0 ? "le sobran " : "le faltan "}{money(Math.abs(d.cash_diff!))}</p>
              <Button size="sm" variant="flat" onPress={review}>
                {d.cash_reviewed ? "Revisado ✓" : "Marcar revisado"}
              </Button>
            </div>
          )}
        </div>
      )}

      {d?.corrections && d.corrections.length > 0 && <p className="text-xs text-soft-light">Corregido {d.corrections.length} {d.corrections.length === 1 ? "vez" : "veces"} desde la hoja del día.</p>}
      {fixing ? (
        <CorrectForm
          p={p}
          date={date}
          branch={branch}
          onDone={() => {
            setFixing(false);
            onSaved();
          }}
        />
      ) : (
        <Button size="sm" variant="light" className="self-start" onPress={() => setFixing(true)}>
          {d?.in_at ? "Corregir llegada, salida o gastos" : "Registrar llegada (no marcó)"}
        </Button>
      )}

      {absence ? (
        <div className="flex flex-col gap-2">
          <Switch size="sm" isSelected={justified} onValueChange={setJustified}>
            Tiene justificación
          </Switch>
          {justified && (
            <Switch size="sm" isSelected={paid} onValueChange={setPaid}>
              Ese día se le paga
            </Switch>
          )}
          <Input size="sm" label="Nota" value={note} onValueChange={setNote} maxLength={300} />
          <div className="flex gap-2">
            <Button size="sm" color="primary" onPress={() => mark("ABSENT", { justified, paid: justified && paid })}>
              Guardar falta
            </Button>
            <Button size="sm" variant="light" onPress={() => setAbsence(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="flat" onPress={() => mark("PRESENT")}>
            Presente
          </Button>
          <Button size="sm" variant="flat" color="danger" onPress={() => setAbsence(true)}>
            Falta
          </Button>
          {p.shift === "FULL" && (
            <>
              <Button size="sm" variant="flat" onPress={() => mark("REST")}>
                Descanso
              </Button>
              <Button size="sm" variant="flat" onPress={() => mark("WORKED_REST")}>
                Trabajó su descanso
              </Button>
            </>
          )}
        </div>
      )}
      {d?.note && !absence && <p className="text-xs text-soft-light">Nota: {d.note}</p>}
      {p.events.map((e) => (
        <p key={e.id} className="flex items-center gap-2 text-sm">
          <Chip size="sm" variant="flat" color={e.type === "INCIDENT" || e.type === "DEDUCTION" ? "warning" : "success"}>
            {EVENT_TYPES[e.type]}
            {e.amount > 0 && " " + money(e.amount)}
          </Chip>
          <span className="flex-1 text-soft-light">{e.note}</span>
          <button type="button" className="cursor-pointer text-xs text-soft-light underline" onClick={() => removeEvent(e.id)}>
            quitar
          </button>
        </p>
      ))}
      {adding ? (
        <div className="flex flex-col gap-2">
          <Select label="Qué pasó" size="sm" selectedKeys={[type]} disallowEmptySelection onSelectionChange={(k) => setType([...k][0] as Event["type"])}>
            {(Object.keys(EVENT_TYPES) as Event["type"][]).map((t) => (
              <SelectItem key={t}>{EVENT_TYPES[t]}</SelectItem>
            ))}
          </Select>
          {(type === "BONUS" || type === "DEDUCTION") && <MoneyInput size="sm" label="Monto en pesos" value={amount} onValueChange={setAmount} />}
          <Input size="sm" label="Nota" value={eventNote} onValueChange={setEventNote} maxLength={300} />
          <div className="flex gap-2">
            <Button size="sm" color="primary" isDisabled={!eventNote.trim() || ((type === "BONUS" || type === "DEDUCTION") && !Number(amount))} onPress={addEvent}>
              Anotar
            </Button>
            <Button size="sm" variant="light" onPress={() => setAdding(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="light" className="self-start" onPress={() => setAdding(true)}>
          + Incidente, exaltación, bono o descuento
        </Button>
      )}
    </div>
  );
}

export default function DayPage() {
  const branch = useParams().branch as BusinessBranch;
  const asked = useSearchParams().get("date");
  const [date, setDate] = useState(() => (asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : caracasDay(new Date())));
  const [people, setPeople] = useState<Person[] | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch(`/api/payroll/day?branch=${branch}&date=${date}`);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error("No se pudo cargar el día");
    setPeople(data.employees);
  }, [branch, date]);
  useEffect(() => {
    setPeople(null);
    load();
  }, [load]);

  const unmarked = (people ?? []).filter((p) => !p.day).length;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5">
      <CardTitle Icon={IconHours24} title="Nómina · hoja del día" />
      <div className="flex flex-wrap items-center gap-3">
        <Input type="date" size="sm" className="max-w-44" value={date} onValueChange={setDate} />
        {people && <p className="text-sm text-soft-light">{unmarked ? `${unmarked} sin marcar` : "Todos marcados"}</p>}
      </div>
      {people === null && <p className="text-sm text-soft-light">Cargando…</p>}
      {people?.length === 0 && <p className="text-sm text-soft-light">No hay empleados en esta tienda.</p>}
      {people?.map((p) => (
        <PersonRow key={p.id + date + (p.day?.status ?? "") + (p.day?.corrections?.length ?? 0) + p.events.length + (p.day?.cash_reviewed ? "r" : "")} p={p} date={date} branch={branch} onSaved={load} />
      ))}
    </div>
  );
}
