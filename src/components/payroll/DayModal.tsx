"use client";

import CardTitle from "@/components/home/CardTitle";

import { MoneyInput } from "@/components/forms/MoneyInput";
import { FIELD, SELECT_FIELD } from "@/components/forms/field-style";

import { authFetch } from "@/lib/auth-fetch";
import type { Attendance } from "@/lib/attendance";
import type { BusinessBranch } from "@/types/businessBranch.types";

import { SHIFT_MAP, type Shift } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { arrivalAnomaly, shiftOnExit, caracasTime, cashDay, to12h, hoursMinutes, LATE_FROM, BACKDATED_ARRIVAL_MIN, minutesOfDay, LATE_TOLERANCE_MIN, lateAlert, cashOff, cashDiffWords, minutesEarly, SHIFT_END } from "@/utils/payroll";
import { Button, Chip, DatePicker, Input, Modal, ModalBody, ModalContent, ModalHeader, Select, SelectItem, Switch, Tab, Tabs } from "@heroui/react";
import { IconAlertTriangle, IconChevronDown, IconPencil, IconUserOff, IconUserPlus } from "@tabler/icons-react";
import { getLocalTimeZone, today, type CalendarDate } from "@internationalized/date";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/app/context/AuthProvider";
import { rolesOf } from "@/types/user.types";

export type Event = { id: string; type: "INCIDENT" | "PRAISE" | "BONUS" | "DEDUCTION" | "ADVANCE" | "NOTE" | "PERMISSION" | "BONUS_SUGGESTION" | "JUSTIFICATION_SUGGESTION"; amount: number; note: string; time?: string };
export type Person = { id: string; name: string; shift: Shift; pending: boolean; has_user: boolean; in_payroll: boolean; day: Attendance | null; events: Event[] };
export const EVENT_TYPES: Record<Event["type"], string> = { INCIDENT: "Incidente", PRAISE: "Exaltación", BONUS: "Bono", DEDUCTION: "Descuento", ADVANCE: "Adelanto", NOTE: "Nota", PERMISSION: "Permiso", BONUS_SUGGESTION: "Merece un bono", JUSTIFICATION_SUGGESTION: "Parece ausencia justificada" };
// The types the app admin picks in the old control of the day card (the rest go through the "Anotar" window).
export const ADMIN_TYPES: Event["type"][] = ["INCIDENT", "PRAISE", "BONUS", "DEDUCTION"];
export const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

export const STATUS: Record<Attendance["status"], string> = { PRESENT: "Presente", ABSENT: "Falta", REST: "Descanso", WORKED_REST: "Trabajó su descanso" };

/** What a row of "Hoy" opens: the money window (expenses and money that came in), the exit window, lunch out / back, or the review of money after they left. */
export type Act = "expenses" | "exit" | "review" | "lunch_out" | "lunch_back";

export type Fix = { arrival: string; cash_in: string; leave: string; cash_out: string; expenses: { amount: string; concept: string }[] };

// Fixes what the person wrote at the post, or records a day they forgot. The old values stay in the record (who changed it and when).
export function CorrectForm({ p, date, branch, onDone, simple }: { p: Person; date: string; branch: BusinessBranch; onDone: () => void; simple?: boolean }) {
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
        <Input variant="bordered" classNames={FIELD} size="sm" type="time" label="Hora de llegada" value={f.arrival} onValueChange={(v) => setF({ ...f, arrival: v })} />
        <MoneyInput variant="bordered" classNames={FIELD} size="sm" label="Dinero inicial (pesos)" value={f.cash_in} onValueChange={(v) => setF({ ...f, cash_in: v })} />
        <Input variant="bordered" classNames={FIELD} size="sm" type="time" label="Hora de salida" value={f.leave} onValueChange={(v) => setF({ ...f, leave: v })} />
        {!simple && <MoneyInput variant="bordered" classNames={FIELD} size="sm" label="Salió con (pesos)" value={f.cash_out} onValueChange={(v) => setF({ ...f, cash_out: v })} />}
      </div>
      {!simple && f.expenses.map((e, i) => (
        <div key={i} className="flex items-center gap-2">
          <MoneyInput variant="bordered" classNames={FIELD} size="sm" label="Gasto" value={e.amount} onValueChange={(v) => setExpense(i, { amount: v })} />
          <Input variant="bordered" classNames={FIELD} size="sm" label="Concepto" value={e.concept} maxLength={80} onValueChange={(v) => setExpense(i, { concept: v })} />
          <button type="button" className="cursor-pointer text-xs text-soft-light underline" onClick={() => setF({ ...f, expenses: f.expenses.filter((_, j) => j !== i) })}>
            quitar
          </button>
        </div>
      ))}
      {!simple && (
        <Button size="sm" variant="light" className="self-start" onPress={() => setF({ ...f, expenses: [...f.expenses, { amount: "", concept: "" }] })}>
          + Gasto
        </Button>
      )}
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

export function PersonRow({ p, date, branch, onSaved, defaultOpen }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; defaultOpen?: boolean }) {
  const d = p.day;
  const [absence, setAbsence] = useState(false);
  const [justified, setJustified] = useState(!!d?.justified);
  const [paid, setPaid] = useState(!!d?.paid);
  const [note, setNote] = useState(d?.note ?? "");

  const mark = async (status: Attendance["status"], extra: object = {}) => {
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, status, note, ...extra }) });
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.message ?? "No se pudo guardar");
    setAbsence(false);
    onSaved();
  };
  const user = useAuthStore((st) => st.user);
  const isAdmin = !!user && rolesOf(user).includes("ADMIN");
  const [fixing, setFixing] = useState(false);
  // Exceptional weeks: a day worked in another shift than their usual one pays the base of that shift (see quincenaPay).
  const setWorked = async (shift: Shift) => {
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, worked_shift: shift }) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo guardar");
    onSaved();
  };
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

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-layer-3 p-4" aria-label="Ajustes del administrador">
      <h3 className="text-xs font-medium uppercase tracking-wide text-soft-light">Ajustes del administrador</h3>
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
        (isAdmin && d?.in_at) && <Button size="sm" variant="flat" className="shrink-0 self-start" startContent={<IconPencil size={16} />} onPress={() => setFixing(true)}>
          {d?.in_at ? "Corregir llegada, salida o gastos" : d ? "Agregar hora de llegada y dinero" : "Registrar llegada a mano"}
        </Button>
      )}

      {d?.in_at && isAdmin && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Turno que trabajó este día</p>
          <Tabs size="sm" fullWidth aria-label="Turno que trabajó este día" classNames={{ tabList: "bg-layer-2 p-1", tab: "h-9", tabContent: "text-light/70 group-data-[selected=true]:text-light" }} selectedKey={d.worked_shift ?? p.shift} onSelectionChange={(k) => setWorked(k as Shift)}>
            {(["MORNING", "AFTERNOON", "FULL"] as Shift[]).map((k) => (
              <Tab key={k} title={SHIFT_MAP[k].title + (k === p.shift ? " (el suyo)" : "")} />
            ))}
          </Tabs>
          {d.worked_shift && d.worked_shift !== p.shift && (
            <Button size="sm" variant="flat" color="success" className="self-start" onPress={() => setWorked(p.shift as Shift)}>
              Pagar el día completo de su turno ({SHIFT_MAP[p.shift as Shift].title})
            </Button>
          )}
          <p className="text-xs text-soft-light">{(d.worked_shift ?? p.shift) === p.shift ? "Su turno de siempre." : "Distinto al suyo: ese día se paga con el sueldo de ese turno entre 30 (el propio de la persona, o el base)."}</p>
        </div>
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
          <Input variant="bordered" classNames={FIELD} size="sm" label="Nota" value={note} onValueChange={setNote} maxLength={300} />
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
          {/* The store administrator only notes who did not come; the pay-related marks are the app admin's. */}
          {isAdmin && !d?.in_at && (
            <Button size="sm" variant="flat" color="danger" onPress={() => setAbsence(true)}>
              {d?.status === "ABSENT" ? "Justificar o cambiar la falta" : "No vino"}
            </Button>
          )}
          {isAdmin && p.shift === "FULL" && (
            <>
              <Button size="sm" variant="flat" onPress={() => mark("REST")}>
                Es su descanso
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
          <Chip size="sm" variant="flat" color={e.type === "INCIDENT" || e.type === "DEDUCTION" ? "warning" : e.type === "PRAISE" || e.type === "BONUS" || e.type === "BONUS_SUGGESTION" ? "success" : "default"}>
            {EVENT_TYPES[e.type]}{e.time && " " + e.time}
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
          <Select variant="bordered" classNames={SELECT_FIELD} label="Qué pasó" size="sm" selectedKeys={[type]} disallowEmptySelection onSelectionChange={(k) => setType([...k][0] as Event["type"])}>
            {ADMIN_TYPES.map((t) => (
              <SelectItem key={t}>{EVENT_TYPES[t]}</SelectItem>
            ))}
          </Select>
          {(type === "BONUS" || type === "DEDUCTION") && <MoneyInput variant="bordered" classNames={FIELD} size="sm" label="Monto en pesos" value={amount} onValueChange={setAmount} />}
          <Input variant="bordered" classNames={FIELD} size="sm" label="Nota" value={eventNote} onValueChange={setEventNote} maxLength={300} />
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
        isAdmin && <Button size="sm" variant="flat" className="shrink-0 self-start" onPress={() => setAdding(true)}>
          + Anotar incidente, exaltación, bono o descuento
        </Button>
      )}
    </section>
  );
}

/** Interim mode: the administrator records someone's arrival (hour now, the money they bring). */
export function ArrivalPanel({ p, date, branch, onSaved, absent }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; absent: boolean }) {
  const isToday = date === caracasDay(new Date());
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  // Today the hour starts as "now" and she may move it back (people arrive before she can write it down); other days she types it.
  const [time, setTime] = useState(() => (date === caracasDay(new Date()) ? caracasTime(new Date()) : ""));
  // Untouched, the hour is the system's at the moment she presses (nothing to type in the usual case); typing one freezes it.
  const [edited, setEdited] = useState(false);
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const hourNow = () => (edited || !isToday ? time : caracasTime(new Date()));
  // The system recognizes the shift from the arrival hour; anything odd (another shift, late, outside every shift, or an hour well before now) needs the reason written down.
  const arrivalAt = hourNow();
  const anomaly = arrivalAt ? arrivalAnomaly(p.shift, arrivalAt) : null;
  const behind = isToday && time ? minutesOfDay(caracasTime(new Date())) - minutesOfDay(time) : 0;
  const backdated = behind > BACKDATED_ARRIVAL_MIN;
  const future = isToday && behind < -3 && !isAdmin;
  const needsNote = (!!anomaly?.kind || backdated) && !isAdmin && !note.trim();
  const call = async (body: object, fail: string) => {
    setBusy(true);
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, ...body }) });
    setBusy(false);
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.message ?? fail);
    onSaved();
  };
  return (
    <div className="flex flex-col gap-5">
      {absent && <p className="rounded-xl bg-danger/10 p-3 text-sm text-danger">Este día está marcado como falta. Si llegó, registra su llegada.</p>}
      <div className="flex flex-col gap-3">
        <Input variant="bordered" classNames={FIELD} type="time" label={isToday ? "Hora de llegada (por defecto, ahora)" : "Hora de llegada de ese día"} value={arrivalAt} onValueChange={(v) => { setEdited(true); setTime(v); }} />
        {future && <p className="text-sm text-danger">La hora de llegada no puede ser futura.</p>}
        {(anomaly?.kind || backdated) && <AnomalyBox title={anomaly?.kind ? ARRIVAL_TITLE[anomaly.kind] : "Hora anterior a la de ahora"} lines={[...(anomaly?.kind ? arrivalLines(p.shift, arrivalAt, anomaly) : []), ...(backdated ? [`Ahora son las ${to12h(caracasTime(new Date()))} y marcas la llegada a las ${to12h(arrivalAt)}.`] : [])]} note={note} onNote={setNote} required={!isAdmin} />}
        <MoneyInput variant="bordered" classNames={FIELD} size="lg" label="Dinero inicial (pesos)" placeholder="0 si no trae" value={cash} onValueChange={setCash} />
      </div>
      <div className="flex flex-col gap-2">
        <Button color="primary" size="lg" className="font-medium" isLoading={busy} isDisabled={!arrivalAt || future || needsNote} onPress={() => call({ correct: { arrival: hourNow(), cash_in: Number(cash) || 0, ...((anomaly?.kind || backdated) && note.trim() ? { arrival_note: note.trim() } : {}) } }, "No se pudo registrar")}>
          Registrar llegada
        </Button>
        {needsNote && <p className="text-center text-xs text-soft-light">Escribe el motivo para poder registrar la llegada.</p>}
      </div>
    </div>
  );
}

/** The administrator counts a person's money in front of her and records the exit with her figure: to lunch, back from it, or the end of the shift. */
export const ARRIVAL_TITLE = { shift: "Hoy entra a otro turno", late: "Llegó tarde", outside: "Llegó fuera de horario" };

/** What is odd about an arrival, in plain words. */
export function arrivalLines(ficha: Shift, arrival: string, a: ReturnType<typeof arrivalAnomaly>): string[] {
  const at = to12h(arrival);
  if (a.kind === "shift") return [`Llegó a las ${at}. Su turno es ${SHIFT_MAP[ficha].title.toLowerCase()}, pero a esta hora entra al turno ${SHIFT_MAP[a.worked].title.toLowerCase()}.`];
  if (a.kind === "outside") return [`Llegó a las ${at}, fuera de todos los turnos. Queda como tardanza de su turno (${SHIFT_MAP[ficha].title.toLowerCase()}).`];
  return [`Llegó a las ${at}, ${hoursMinutes(a.late)} después de las ${to12h(LATE_FROM[a.worked])}. Queda como tardanza.`];
}

/** A yellow box that says in plain words what is different today and asks for the reason, which stays in the record of the day. The shift is never chosen here: the system decides it. */
export function AnomalyBox({ title, lines, note, onNote, required }: { title: string; lines: string[]; note: string; onNote: (v: string) => void; required: boolean }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-4 rounded-2xl border-2 border-warning/60 bg-warning/15 p-6">
      <p className="flex items-center gap-3 text-lg font-semibold">
        <IconAlertTriangle size={26} className="shrink-0 text-warning" /> {title}
      </p>
      {lines.map((l) => (
        <p key={l} className="text-base leading-relaxed">
          {l}
        </p>
      ))}
      <Input variant="bordered" classNames={FIELD} label={required ? "Escribe el motivo (obligatorio)" : "Motivo (opcional)"} placeholder="Ej.: cita médica, permiso del dueño, cubre a un compañero…" value={note} onValueChange={onNote} maxLength={300} />
    </div>
  );
}

/**
 * The end of the shift. The system decides the shift of the day from the arrival and exit hours; if that is another shift than theirs, or they leave
 * early, it says so in plain words and asks for the reason (required of the store administrator): it stays in the record of the day.
 */
export function EndPanel({ p, d, busy, put }: { p: Person; d: NonNullable<Person["day"]>; busy: boolean; put: (patch: object) => Promise<boolean> }) {
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  const [why, setWhy] = useState("");
  // The warning is not shown up front: the button only carries a discreet mark, and the window opens when she presses it (the exit hour is frozen then).
  const [asking, setAsking] = useState<string | null>(null);
  const current = (d.worked_shift ?? p.shift) as Shift;
  const judge = (now: string) => {
    const final = d.arrival ? shiftOnExit(p.shift, d.arrival, now) : current;
    const early = minutesEarly(final, now);
    const leavesEarly = early > LATE_TOLERANCE_MIN;
    const lines: string[] = [];
    if (final !== p.shift) lines.push(`Llegó a las ${to12h(d.arrival)} y se va a las ${to12h(now)}: hoy cuenta como turno ${SHIFT_MAP[final].title.toLowerCase()} (su turno es ${SHIFT_MAP[p.shift].title.toLowerCase()}).`);
    if (leavesEarly) lines.push(`Su turno termina a las ${to12h(SHIFT_END[final])} y se va ${hoursMinutes(early)} antes.`);
    return { final, odd: final !== p.shift || leavesEarly, lines };
  };
  // The hour they really left: null = now. A shift nobody closed on its day (a past date) must say it, and she may not know their money any more.
  const nowHm = caracasTime(new Date());
  const past = !!d.date && d.date < caracasDay(new Date());
  const [hm, setHm] = useState<string | null>(null);
  const exitHm = hm ?? nowHm;
  const badTime = (!!hm && !past && hm > nowHm) || (!!hm && !!d.arrival && hm <= d.arrival) || (past && hm === null);
  const nowOdd = judge(exitHm).odd;
  const at = asking !== null ? judge(asking) : null;
  // The money they leave with is counted here and measured against what they should have (came with − expenses): the app does the sum.
  const [count, setCount] = useState("");
  const expected = cashDay(d).expected;
  const counted = count === "" ? null : Number(count);
  const diff = counted === null ? null : counted - expected;
  const send = (odd: boolean) => put({ end_cash: past ? counted : (counted ?? 0), ...(hm ? { out_at: hm } : {}), ...(odd && why.trim() ? { exit_note: why.trim() } : {}) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-soft-light">Debería tener</span>
          <span className="font-medium">{money(expected)}</span>
        </div>
        <MoneyInput size="sm" variant="bordered" classNames={FIELD} label="Dinero con el que sale (pesos)" value={count} onValueChange={setCount} />
        {diff !== null && <p className={"text-sm font-medium " + (diff === 0 ? "text-success" : "text-danger")}>{diff === 0 ? "Cuadra" : diff > 0 ? `Le sobran ${money(diff)}` : `Le faltan ${money(-diff)}`}</p>}
        <TimeOf12 label="¿A qué hora salió?" value={exitHm} onChange={setHm} />
        {badTime && <p className="text-sm font-medium text-danger">{past && hm === null ? "Escribe a qué hora salió." : exitHm > nowHm && !past ? "Esa hora todavía no ha llegado." : `Llegó a las ${to12h(d.arrival)}: no puede salir antes.`}</p>}
        {past && <p className="text-sm text-soft-light">Este turno quedó sin cerrar. Si ya no puedes contar su dinero, déjalo vacío: queda cerrado sin diferencia.</p>}
      </div>
      <ExitPanel
        title={`Salida de ${p.name.split(" ")[0]}`}
        // the warning only shows once she has declared the exit by writing the money they leave with
        hint={counted !== null && nowOdd ? "Esta salida tiene una advertencia: la verás al marcarla." : "Cuenta su dinero y escríbelo: la app calcula la diferencia."}
        button="Marcar salida del local"
        warn={counted !== null && nowOdd}
        disabled={(counted === null && !past) || badTime}
        busy={busy}
        onGo={() => {
          const now = exitHm;
          if (!judge(now).odd) return send(false);
          setWhy("");
          setAsking(now);
        }}
      />
      <Modal isOpen={asking !== null} onClose={() => setAsking(null)} placement="center" size="xl">
        <ModalContent>
          <ModalHeader>Salida de {p.name.split(" ")[0]}</ModalHeader>
          <ModalBody className="gap-6 px-6 pb-8">
            {at && <AnomalyBox title={at.final !== p.shift ? "Hoy cuenta como otro turno" : "Se va antes de tiempo"} lines={at.lines} note={why} onNote={setWhy} required={!isAdmin} />}
            <div className="flex gap-2">
              <Button
                color="primary"
                size="lg"
                className="flex-1 font-medium"
                isLoading={busy}
                isDisabled={!isAdmin && !why.trim()}
                onPress={async () => {
                  await send(true);
                  setAsking(null);
                }}
              >
                Marcar salida
              </Button>
              <Button size="lg" variant="flat" onPress={() => setAsking(null)}>
                Cancelar
              </Button>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </div>
  );
}

/** Money of someone's own that moves during their shift, written the moment it happens (instead of the paper notebook): an expense, or money that came in. */
export function ExpensesPanel({ p, busy, put }: { p: Person; busy: boolean; put: (patch: object) => Promise<boolean> }) {
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [amount, setAmount] = useState("");
  const [concept, setConcept] = useState("");
  const add = async () => {
    const entry = { amount: Math.round(Number(amount)), concept: concept.trim() };
    if (await put(kind === "expense" ? { add_expense: entry } : { add_income: entry })) {
      setAmount("");
      setConcept("");
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
      <Tabs size="sm" fullWidth selectedKey={kind} onSelectionChange={(k) => setKind(k as "expense" | "income")} aria-label="Tipo de movimiento">
        <Tab key="expense" title="Gasto" />
        <Tab key="income" title="Le entró dinero" />
      </Tabs>
      <p className="font-medium">{kind === "expense" ? `Registrar un gasto de ${p.name.split(" ")[0]}` : `Dinero que le entró a ${p.name.split(" ")[0]}`}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <MoneyInput size="sm" variant="bordered" classNames={FIELD} label="Monto (pesos)" value={amount} onValueChange={setAmount} />
        <Input size="sm" variant="bordered" classNames={FIELD} label={kind === "expense" ? "¿En qué?" : "¿De qué?"} value={concept} maxLength={80} onValueChange={setConcept} />
        <Button color="primary" size="lg" className="shrink-0 font-medium" isLoading={busy} isDisabled={!(Number(amount) >= 1)} onPress={add}>
          Agregar
        </Button>
      </div>
    </div>
  );
}

/**
 * Going to lunch, or coming back from it. Going: she counts their money and the morning is left settled (optional). Coming back: from here it counts as a
 * new shift: she writes what they come back with (they may have left money at home), and "lo que le quedó" fills the usual case in one tap.
 */
export function LunchPanel({ back, d, busy, put }: { back: boolean; d: NonNullable<Person["day"]>; busy: boolean; put: (patch: object) => Promise<boolean> }) {
  const [count, setCount] = useState("");
  const nowHm = caracasTime(new Date());
  const [hm, setHm] = useState<string | null>(null); // null = they leave / come back now
  const atHm = hm ?? nowHm;
  // Leaving at an earlier hour: money written after it belongs to the afternoon, so it is not part of what they should have when leaving.
  const later = (m: { at: string }) => !back && !!hm && caracasTime(new Date(m.at)) >= hm;
  const movedLater = [...(d.expenses ?? []), ...(d.income ?? [])].some(later);
  const expected = cashDay({ ...d, expenses: d.expenses?.filter((m) => !later(m)), income: d.income?.filter((m) => !later(m)) }).expected;
  const counted = count === "" ? null : Number(count);
  const diff = counted === null ? null : counted - expected;
  const sinceHm = back ? (d.breaks?.length ? caracasTime(new Date(d.breaks[d.breaks.length - 1].out_at)) : "00:00") : (d.arrival ?? "00:00");
  const badTime = !!hm && (hm > nowHm || hm <= sinceHm);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-soft-light">{back ? "Lo que le quedó al salir" : "Debería tener"}</span>
          <span className="font-medium">{money(expected)}</span>
        </div>
        <MoneyInput size="sm" variant="bordered" classNames={FIELD} label={back ? "Dinero con el que vuelve (pesos)" : "Dinero con el que sale a almorzar (pesos)"} value={count} onValueChange={setCount} />
        {back && (
          <div>
            <Button size="sm" variant="flat" onPress={() => setCount(String(expected))}>
              Lo que le quedó: {money(expected)}
            </Button>
          </div>
        )}
        {!back && diff !== null && <p className={"text-sm font-medium " + (diff === 0 ? "text-success" : "text-danger")}>{diff === 0 ? "Cuadra: la mañana queda cerrada" : diff > 0 ? `Le sobran ${money(diff)}` : `Le faltan ${money(-diff)}`}</p>}
        <TimeOf12 label={back ? "¿A qué hora volvió?" : "¿A qué hora salió?"} value={atHm} onChange={setHm} />
        {badTime && <p className="text-sm font-medium text-danger">{atHm > nowHm ? "Esa hora todavía no ha llegado." : back ? `Salió a las ${to12h(sinceHm)}: no puede volver antes.` : `Llegó a las ${to12h(sinceHm)}: no puede salir antes.`}</p>}
        {movedLater && <p className="text-sm text-warning">Hay dinero anotado después de esa hora: cuenta para la tarde.</p>}
        {back && <p className="text-sm text-soft-light">Si vuelve con otro monto (por ejemplo dejó dinero en casa), escríbelo: desde aquí cuenta como un turno nuevo.</p>}
      </div>
      <Button color="primary" size="lg" className="font-medium" isLoading={busy} isDisabled={badTime} onPress={() => put({ lunch_cash: counted, ...(hm ? (back ? { back_at: hm } : { out_at: hm }) : {}) })}>
        {back ? "Volvió de almorzar" : "Salió a almorzar"}
      </Button>
      <p className="text-center text-xs text-soft-light">{back ? "Sin escribir nada, sigue con lo que tenía." : "Si no cuentas su dinero ahora, la cuenta sigue corriendo hasta la salida."}</p>
    </div>
  );
}

/** Hour, minutes and am/pm in three selectors; the value goes out as "HH:MM" (24 h) so the rest of the app is unchanged. */
export function TimeOf12({ label, value, onChange }: { label: string; value: string; onChange: (hhmm: string) => void }) {
  const [h, m] = value.split(":").map(Number);
  const hour12 = h % 12 || 12;
  const pm = h >= 12;
  const set = (nh12: number, nm: number, npm: boolean) => onChange(`${String((nh12 % 12) + (npm ? 12 : 0)).padStart(2, "0")}:${String(nm).padStart(2, "0")}`);
  const pick = (k: unknown) => Number([...(k as Set<string>)][0]);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-soft-light">{label}</span>
      <div className="grid grid-cols-3 gap-2">
        <Select aria-label="Hora" variant="bordered" classNames={SELECT_FIELD} size="sm" selectedKeys={[String(hour12)]} disallowEmptySelection onSelectionChange={(k) => set(pick(k), m, pm)}>
          {Array.from({ length: 12 }, (_, i) => <SelectItem key={String(i + 1)}>{String(i + 1)}</SelectItem>)}
        </Select>
        <Select aria-label="Minutos" variant="bordered" classNames={SELECT_FIELD} size="sm" selectedKeys={[String(m)]} disallowEmptySelection onSelectionChange={(k) => set(hour12, pick(k), pm)}>
          {Array.from({ length: 60 }, (_, i) => <SelectItem key={String(i)} textValue={String(i).padStart(2, "0")}>{String(i).padStart(2, "0")}</SelectItem>)}
        </Select>
        <Select aria-label="am o pm" variant="bordered" classNames={SELECT_FIELD} size="sm" selectedKeys={[pm ? "1" : "0"]} disallowEmptySelection onSelectionChange={(k) => set(hour12, m, pick(k) === 1)}>
          <SelectItem key="0">am</SelectItem>
          <SelectItem key="1">pm</SelectItem>
        </Select>
      </div>
      <p className="text-xs text-soft-light">Por defecto, ahora ({to12h(caracasTime(new Date()))}). Cámbialo si olvidó registrarlo.</p>
    </div>
  );
}

export async function putDay(employee_id: string, date: string, patch: object) {
  const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id, date, ...patch }) });
  if (!res.ok) {
    toast.error((await res.json().catch(() => null))?.message ?? "No se pudo guardar");
    return false;
  }
  return true;
}

/** Expenses or exit of one person, each in its own small window (so saving one thing never makes the other wait). */
export function ActWindow({ act, p, date, onSaved, onClose }: { act: "expenses" | "exit" | "lunch_out" | "lunch_back"; p: Person; date: string; onSaved: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const d = p.day;
  const put = async (patch: object) => {
    setBusy(true);
    const ok = await putDay(p.id, date, patch);
    setBusy(false);
    if (ok) {
      onSaved();
      if ("end_cash" in patch || "lunch_cash" in patch) onClose();
    }
    return ok;
  };
  const first = p.name.split(" ")[0];
  return (
    <Modal isOpen onClose={onClose} placement="center" size="lg" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader>{act === "expenses" ? `Dinero de ${first}` : act === "exit" ? `Salida de ${first}` : act === "lunch_out" ? `Almuerzo de ${first}` : `${first} vuelve de almorzar`}</ModalHeader>
        <ModalBody className="gap-4 px-6 pb-6">
          {!d ? (
            <p className="py-6 text-center text-sm text-soft-light">Todavía no tiene la llegada marcada hoy. Márcala primero y vuelve a abrir esta ventana.</p>
          ) : act === "expenses" ? (
            <>
              <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
                <div className="flex justify-between gap-4">
                  <span className="text-soft-light">Llegó con</span>
                  <span>{money(d.cash_in ?? 0)}</span>
                </div>
                {[...(d.expenses ?? []).map((e) => ({ ...e, sign: -1 })), ...(d.income ?? []).map((e) => ({ ...e, sign: 1 }))]
                  .sort((x, y) => x.at.localeCompare(y.at))
                  .map((e) => (
                    <p key={e.sign + e.at} className="flex justify-between gap-4 pl-3 text-sm text-soft-light">
                      <span>
                        {to12h(caracasTime(new Date(e.at)))} · {e.concept || (e.sign > 0 ? "Sin motivo" : "Sin concepto")}
                      </span>
                      <span className="flex items-baseline gap-3">
                        {e.sign > 0 ? "+" : "−"} {money(e.amount)}
                        <button type="button" className="cursor-pointer text-xs underline disabled:opacity-50" disabled={busy} onClick={() => put(e.sign > 0 ? { remove_income: e.at } : { remove_expense: e.at })}>
                          quitar
                        </button>
                      </span>
                    </p>
                  ))}
                <div className="flex justify-between gap-4 font-medium">
                  <span className="text-soft-light">Debería tener ahora</span>
                  <span>{money(cashDay(d).expected)}</span>
                </div>
              </div>
              <ExpensesPanel p={p} busy={busy} put={put} />
              <Button size="lg" variant="flat" onPress={onClose}>
                Listo
              </Button>
            </>
          ) : act === "exit" ? (
            <EndPanel p={p} d={d} busy={busy} put={put} />
          ) : (
            <LunchPanel back={act === "lunch_back"} d={d} busy={busy} put={put} />
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

export function ExitPanel({ title, hint, button, busy, disabled, warn, onGo }: { title: string; hint: string; button: string; busy: boolean; disabled?: boolean; warn?: boolean; onGo: () => void }) {
  return (
    <div className="flex flex-col gap-2" aria-label={title}>
      <Button color="primary" size="lg" className="font-medium" isLoading={busy} isDisabled={disabled} onPress={onGo} endContent={warn ? <IconAlertTriangle size={20} className="text-warning" aria-label="Con advertencia" /> : undefined}>
        {button}
      </Button>
      <p className="text-center text-xs text-soft-light">{hint}</p>
    </div>
  );
}

/** What a person did on a day, read-only, and the one thing the store administrator decides: that they may leave because their money is right. */
export function DaySummary({ p, date, branch, onSaved, readOnly, extra, after, onAct }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; readOnly: boolean; extra?: React.ReactNode; after?: React.ReactNode; onAct?: (a: "exit") => void }) {
  const d = p.day;
  const [busy, setBusy] = useState(false);
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  const [fixing, setFixing] = useState(false);
  // The store administrator records only today; earlier days are read-only for her (the app admin can still fix them).
  const locked = readOnly || (!isAdmin && date !== caracasDay(new Date()));
  // Rare actions live together at the bottom, quiet, so the day and its one main action read first.
  const canFix = !isAdmin && !locked && !!d?.in_at;
  const footer = !fixing && (canFix || extra) ? (
    <div className="flex shrink-0 flex-col gap-2 border-t border-soft-light/15 pt-4">
      <p className="text-xs font-medium uppercase tracking-wide text-soft-light">Otras acciones</p>
      <div className="flex flex-wrap gap-2 [&>*]:shrink-0">
        {canFix && <Button size="sm" variant="flat" startContent={<IconPencil size={18} />} onPress={() => setFixing(true)}>Corregir llegada o salida</Button>}
        {extra}
      </div>
    </div>
  ) : null;
  if (!d?.in_at) return (
    <div className="flex flex-col gap-4">
      {locked ? <p className="rounded-2xl bg-layer-3 p-4 text-soft-light">{p.name} no tiene registro este día.</p> : <ArrivalPanel p={p} date={date} branch={branch} onSaved={onSaved} absent={d?.status === "ABSENT"} />}
      {after}
      {footer}
    </div>
  );
  const spent = (d.expenses ?? []).reduce((t, e) => t + e.amount, 0);
  const income = (d.income ?? []).reduce((t, e) => t + e.amount, 0);
  const expected = cashDay(d).expected;
  const onShift = !!d.in_at && !d.leave && !locked;
  const time = (iso?: string) => (iso ? to12h(caracasTime(new Date(iso))) : "");
  const put = async (patch: object) => {
    setBusy(true);
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, date, ...patch }) });
    setBusy(false);
    if (!res.ok) {
      toast.error((await res.json().catch(() => null))?.message ?? "No se pudo guardar");
      return false;
    }
    onSaved();
    return true;
  };
  const Row = ({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) => (
    <div className={"flex items-baseline justify-between gap-4 " + (strong ? "font-medium" : "")}>
      <span className="text-soft-light">{label}</span>
      <span>{value}</span>
    </div>
  );
  const pastDay = date < caracasDay(new Date());
  const state: { label: string; color: "success" | "danger" | "warning" | "default" } =
    d.status === "ABSENT" ? { label: d.justified ? "Falta justificada" : "Falta sin justificar", color: d.justified ? "warning" : "danger" }
    : d.status === "REST" ? { label: "Descanso", color: "default" }
    : !d.leave ? (pastDay ? { label: "Sin salida registrada", color: "danger" } : (d.breaks ?? []).length && !d.breaks![d.breaks!.length - 1].back_at ? { label: "Almorzando", color: "warning" } : { label: "En turno", color: "success" })
    : { label: "Turno terminado", color: "default" };
  const Tile = ({ label, value, tone, children }: { label: string; value: React.ReactNode; tone?: "danger" | "warning"; children?: React.ReactNode }) => (
    <div className={"flex min-w-0 shrink-0 flex-col gap-0.5 rounded-2xl p-3 " + (tone === "danger" ? "bg-danger/15" : "bg-layer-3")}>
      <span className="text-xs text-soft-light">{label}</span>
      <span className={"text-lg font-semibold tabular-nums " + (tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "")}>{value}</span>
      {children}
    </div>
  );
  const present = d.status === "PRESENT" || d.status === "WORKED_REST";
  return (
    <div className="flex flex-col gap-4 [&>*]:shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        <Chip variant="flat" color={state.color} size="md">{state.label}</Chip>
        {present && lateAlert(d) && <Chip variant="flat" color="warning" size="md">{hoursMinutes(d.late_min!)} tarde</Chip>}
        {cashOff(d) && !d.cash_reviewed && <Chip variant="flat" color="danger" size="md">Dinero sin cuadrar</Chip>}
        {d.corrections && d.corrections.length > 0 && <span className="text-xs text-soft-light">Corregido {d.corrections.length} {d.corrections.length === 1 ? "vez" : "veces"}</span>}
      </div>
      {present && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Tile label="Llegó" value={d.arrival ? to12h(d.arrival) : "sin hora"} />
          <Tile label="Salió" value={d.leave ? to12h(d.leave) : "Sin salida"} tone={!d.leave && pastDay ? "danger" : undefined}>
            {!d.leave && !locked && onAct && (
              <Button size="sm" color={pastDay ? "danger" : "primary"} variant="flat" className="mt-1 self-start" onPress={() => onAct("exit")}>
                Cerrar turno
              </Button>
            )}
          </Tile>
          {d.leave && d.cash_out != null ? (
            <Tile label="Salió con" value={money(d.cash_out)} tone={cashOff(d) && !d.cash_reviewed ? "danger" : undefined}>
              <span className={"text-xs " + (cashOff(d) ? "text-danger" : "text-success")}>{cashOff(d) ? cashDiffWords(d, money) : "Cuadra"}</span>
            </Tile>
          ) : (
            <Tile label={d.leave ? "Dinero" : "Debería tener ahora"} value={money(expected)} />
          )}
        </div>
      )}
      <section className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4" aria-label="Detalle del día">
        <h3 className="text-xs font-medium uppercase tracking-wide text-soft-light">Detalle del día</h3>
        {d.status === "ABSENT" ? (
          <p className="text-soft-light">No vino este día.</p>
        ) : d.status === "REST" ? (
          <p className="text-soft-light">Día de descanso.</p>
        ) : (
          <>
            {d.worked_shift && d.worked_shift !== p.shift && <Row label="Turno de este día" value={SHIFT_MAP[d.worked_shift as Shift]?.title + (d.shift_set_by ? ` · lo marcó ${d.shift_set_by.by_name.split(" ")[0]}` : "")} />}
            {d.arrival_note && <Row label="Nota de llegada" value={d.arrival_note} />}
            {d.early_exit_min ? <Row label="Salió temprano" value={`${hoursMinutes(d.early_exit_min)} antes`} /> : null}
            {d.exit_note && <Row label="Nota de salida" value={d.exit_note} />}
            <Row label="Dinero con el que llegó" value={money(d.cash_in ?? 0)} />
            {spent > 0 && <Row label={`Gastos del día (${d.expenses!.length})`} value={"− " + money(spent)} />}
            {(d.expenses ?? []).map((e, i) => (
              <p key={i} className="flex justify-between gap-4 pl-3 text-sm text-soft-light">
                <span>
                  {e.at ? time(e.at) + " · " : ""}
                  {e.concept || "Sin concepto"}
                </span>
                <span>{money(e.amount)}</span>
              </p>
            ))}
            {income > 0 && <Row label={`Dinero que le entró (${d.income!.length})`} value={"+ " + money(income)} />}
            {(d.income ?? []).map((e, i) => (
              <p key={i} className="flex justify-between gap-4 pl-3 text-sm text-soft-light">
                <span>
                  {e.at ? time(e.at) + " · " : ""}
                  {e.concept || "Sin motivo"}
                </span>
                <span>{money(e.amount)}</span>
              </p>
            ))}
            {(spent > 0 || income > 0 || (d.breaks ?? []).some((b) => b.back_cash != null)) && <Row label="Debería tener" value={money(expected)} strong />}
            {(d.breaks ?? []).map((b, i) => (
              <Row key={i} label="Almuerzo" value={`${time(b.out_at)} – ${b.back_at ? `${time(b.back_at)} (${Math.round((new Date(b.back_at).getTime() - new Date(b.out_at).getTime()) / 60000)} min)` : "sin volver"} ${b.out_cash != null ? ` · ${money(b.out_cash)}${b.back_cash != null ? ` → ${money(b.back_cash)}` : ""}` : ""}`} />
            ))}
          </>
        )}
        {d.note && <p className="text-sm text-soft-light">Nota: {d.note}</p>}
      </section>
      {!locked && d.leave && cashOff(d) && !d.cash_reviewed && (
        <Button color="danger" variant="flat" isLoading={busy} onPress={() => put({ cash_reviewed: true })}>
          Marcar diferencia como revisada
        </Button>
      )}
      {d.leave && d.exit_approved && <p className="text-sm text-soft-light">Salida verificada a las {time(d.exit_approved.at)}.</p>}
      {fixing && <CorrectForm simple p={p} date={date} branch={branch} onDone={() => { setFixing(false); onSaved(); }} />}
      {footer}
    </div>
  );
}

export const createCashierUser = async (employeeId: string) => {
  const res = await authFetch("/api/payroll/employee/user", { method: "POST", body: JSON.stringify({ employee_id: employeeId }) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo crear el usuario"), false;
  return true;
};

/** In a person's window: the same action as the sheet's button, for someone who has no user yet. */
export function CreateUserButton({ p, onDone }: { p: Person; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" variant="flat" isLoading={busy} startContent={<IconUserPlus size={18} />} onPress={async () => {
      setBusy(true);
      const ok = await createCashierUser(p.id);
      setBusy(false);
      if (!ok) return;
      toast.success(`Usuario creado para ${p.name}: entra con su cédula como clave`);
      onDone();
    }}>
      Crear usuario de cajera
    </Button>
  );
}

/** Marks that someone's contract ended: last day (today by default, never future) and the reason. Only the status; whatever is settled at leaving is the app admin's. */
export function TerminateButton({ p, onDone }: { p: Person; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState<CalendarDate>(() => today(getLocalTimeZone()));
  const [reason, setReason] = useState("");
  const go = async () => {
    setBusy(true);
    const res = await authFetch("/api/payroll/employee/terminate", { method: "POST", body: JSON.stringify({ employee_id: p.id, day: day.toString(), reason }) });
    const data = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo guardar");
    toast.success(`${p.name}: contrato terminado`);
    setOpen(false);
    onDone();
  };
  return (
    <>
      <Button size="sm" variant="flat" color="warning" startContent={<IconUserOff size={18} />} onPress={() => { setDay(today(getLocalTimeZone())); setReason(""); setOpen(true); }}>
        Terminó su contrato
      </Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <ModalContent>
          <ModalHeader className="flex flex-col gap-0">
            Terminar el contrato
            <span className="text-sm font-normal capitalize text-soft-light">{p.name}</span>
          </ModalHeader>
          <ModalBody className="gap-3 pb-6">
            <DatePicker label="Último día" variant="bordered" size="sm" radius="lg" value={day} maxValue={today(getLocalTimeZone())} onChange={(v) => v && setDay(v as CalendarDate)} />
            <Input label="Motivo" variant="bordered" size="sm" radius="lg" value={reason} onValueChange={setReason} />
            <p className="text-sm text-soft-light">Dejará de aparecer en la hoja del día.</p>
            <Button color="danger" isLoading={busy} isDisabled={!reason.trim()} onPress={go}>Confirmar</Button>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}

/** One person's day in a window opened from the notebook: a summary for everyone, the full controls below it for the app admin. */
export function ModalSummaryTitle({ name }: { name: string }) {
  return <p className="text-xl font-medium">{name}</p>;
}

export function DayModal({ target, readOnly, preload, branch, onClose, onSaved }: { target: { id: string; date: string; act?: Act } | null; readOnly: boolean; preload: string; branch: BusinessBranch; onClose: () => void; onSaved: () => void }) {
  const user = useAuthStore((st) => st.user);
  const isAdmin = !!user && rolesOf(user).includes("ADMIN");
  // The request brings the whole day, so it is kept per date: opening another person of the same day is instant; saving refreshes it.
  const [day, setDay] = useState<{ date: string; people: Person[] } | null>(null);
  const date = target?.date ?? preload;
  // What the last load answered: a window never opens on a snapshot taken before the person arrived or before their last change.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // The exit window can also be asked for from inside the person's day ("Cerrar turno").
  const [asked, setAsked] = useState<"exit" | null>(null);
  useEffect(() => setAsked(null), [target?.id, target?.date]);
  const act = asked ?? target?.act;
  const openKey = target ? `${target.id}:${act ?? ""}:${target.date}` : null;
  const load = useCallback(async () => {
    if (!date) return;
    const res = await authFetch(`/api/payroll/day?branch=${branch}&date=${date}`);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error("No se pudo cargar el día");
    setDay({ date, people: data.employees as Person[] });
  }, [branch, date]);
  useEffect(() => {
    // Every time a window opens the day is read again: the copy kept from earlier may not have the person's arrival yet.
    setLoadedFor(null);
    load().then(() => setLoadedFor(openKey));
  }, [load, openKey]);
  const person = day && day.date === date ? (day.people.find((p) => p.id === target?.id) ?? null) : null;
  const when = target ? new Date(target.date + "T12:00:00").toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" }) : "";
  if (target && (act === "expenses" || act === "exit" || act === "lunch_out" || act === "lunch_back")) {
    // the window opens when the day has loaded (a moment); the list inside follows each save
    return person && loadedFor === openKey ? <ActWindow act={act} p={person} date={target.date} onSaved={() => { load(); onSaved(); }} onClose={asked ? () => setAsked(null) : onClose} /> : null;
  }
  return (
    <Modal isOpen={!!target} onClose={onClose} size="2xl" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <span className="text-xl capitalize">{person?.name ?? "Cargando…"}</span>
          <span className="text-sm font-normal text-soft-light first-letter:uppercase">
            {when}
            {person && " · " + (SHIFT_MAP[person.shift as Shift]?.title ?? "")}
          </span>
        </ModalHeader>
        <ModalBody className="gap-4 pb-6 [&>*]:shrink-0">
          {target && person ? (
            <>
              <DaySummary
                key={JSON.stringify(person.day)}
                readOnly={readOnly}
                p={person}
                date={target.date}
                branch={branch}
                onSaved={() => { load(); onSaved(); }}
                onAct={setAsked}
                after={isAdmin ? (
                  <PersonRow
                    key={person.id + (person.day?.status ?? "") + (person.day?.corrections?.length ?? 0) + person.events.length + (person.day?.cash_reviewed ? "r" : "") + (person.day?.worked_shift ?? "")}
                    p={person}
                    date={target.date}
                    branch={branch}
                    onSaved={() => { load(); onSaved(); }}
                  />
                ) : undefined}
                extra={
                  <>
                    {!person.has_user && !person.pending && <CreateUserButton p={person} onDone={load} />}
                    {!readOnly && <TerminateButton p={person} onDone={() => { onSaved(); onClose(); }} />}
                  </>
                }
              />
            </>
          ) : (
            <div className="flex flex-col gap-3" aria-label="Cargando">
              {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-layer-3" style={{ animationDelay: `${i * 120}ms` }} />)}
            </div>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

