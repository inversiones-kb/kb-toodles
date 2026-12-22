"use client";

import CardTitle from "@/components/home/CardTitle";
import { SHIFT_TONE } from "@/components/payroll/shift-tone";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { FIELD, SELECT_FIELD } from "@/components/forms/field-style";
import { NoteModal } from "@/components/payroll/NoteModal";
import { authFetch } from "@/lib/auth-fetch";
import type { Attendance } from "@/lib/attendance";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { SHIFT_MAP, type Shift } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { arrivalAnomaly, mayLunch, shiftOnExit, caracasTime, cashDay, to12h, hoursMinutes, SHIFT_START, LATE_FROM, BACKDATED_ARRIVAL_MIN, minutesOfDay, LATE_TOLERANCE_MIN, lateAlert, cashOff, cashDiffWords, minutesEarly, quincenaDates, SHIFT_END, SHIFT_HOURS, AFTERNOON_FROM, dayLabel } from "@/utils/payroll";
import { Button, Chip, DatePicker, Input, Modal, ModalBody, ModalContent, ModalHeader, Popover, PopoverContent, PopoverTrigger, Select, SelectItem, Switch, Tab, Tabs, Tooltip } from "@heroui/react";
import { IconAlertTriangle, IconCash, IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconCalendarMonth, IconClockHour4, IconFileCheck, IconHelpCircle, IconHours24, IconMoon, IconNotes, IconPencil, IconUserOff, IconToolsKitchen2, IconUserPlus, IconX } from "@tabler/icons-react";
import { getLocalTimeZone, today, type CalendarDate } from "@internationalized/date";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/app/context/AuthProvider";
import { rolesOf } from "@/types/user.types";

// The notebook, on screen: for each person of the store, what the attendance post recorded that day and what the admin decides
// (present, absence with or without justification, rest). An absence is unjustified, and takes the day off the pay, unless justified here.

type Event = { id: string; type: "INCIDENT" | "PRAISE" | "BONUS" | "DEDUCTION" | "NOTE" | "PERMISSION" | "BONUS_SUGGESTION" | "JUSTIFICATION_SUGGESTION"; amount: number; note: string; time?: string };
type Person = { id: string; name: string; shift: Shift; pending: boolean; has_user: boolean; in_payroll: boolean; day: Attendance | null; events: Event[] };
const EVENT_TYPES: Record<Event["type"], string> = { INCIDENT: "Incidente", PRAISE: "Exaltación", BONUS: "Bono", DEDUCTION: "Descuento", NOTE: "Nota", PERMISSION: "Permiso", BONUS_SUGGESTION: "Merece un bono", JUSTIFICATION_SUGGESTION: "Parece ausencia justificada" };
// The types the app admin picks in the old control of the day card (the rest go through the "Anotar" window).
const ADMIN_TYPES: Event["type"][] = ["INCIDENT", "PRAISE", "BONUS", "DEDUCTION"];
const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

const STATUS: Record<Attendance["status"], string> = { PRESENT: "Presente", ABSENT: "Falta", REST: "Descanso", WORKED_REST: "Trabajó su descanso" };

/** What a row of "Hoy" opens: the money window (expenses and money that came in), the exit window, lunch out / back, or the review of money after they left. */
type Act = "expenses" | "exit" | "review" | "lunch_out" | "lunch_back";

type Fix = { arrival: string; cash_in: string; leave: string; cash_out: string; expenses: { amount: string; concept: string }[] };

// Fixes what the person wrote at the post, or records a day they forgot. The old values stay in the record (who changed it and when).
function CorrectForm({ p, date, branch, onDone, simple }: { p: Person; date: string; branch: BusinessBranch; onDone: () => void; simple?: boolean }) {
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

function PersonRow({ p, date, branch, onSaved, defaultOpen }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; defaultOpen?: boolean }) {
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
    toast.success("Turno del día guardado");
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
  const review = async () => {
    await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, date, cash_reviewed: !d?.cash_reviewed }) });
    onSaved();
  };
  const late = !!d && lateAlert(d);
  const noMatch = !!d && cashOff(d);

  const [open, setOpen] = useState(!!defaultOpen);
  const onShift = !!d?.in_at && !d.leave;
  const expected = (d?.cash_in ?? 0) - (d?.expenses ?? []).reduce((t, e) => t + e.amount, 0);
  // What matters of this person, in one line.
  const summary = !d
    ? "Aún no marcó su llegada"
    : d.status === "ABSENT"
      ? d.justified ? "Falta justificada" : "Falta sin justificar"
      : d.status === "REST"
        ? "Descanso"
        : onShift
          ? `Llegó ${to12h(d.arrival)} · debería tener ${money(expected)}`
          : d.in_at
            ? `${to12h(d.arrival)} – ${to12h(d.leave!)}${noMatch ? ` · ${cashDiffWords(d, money)}` : " · cuadra"}`
            : d.status === "PRESENT" ? "Presente, marcado a mano (sin hora de llegada)" : STATUS[d.status];
  const needsLook = noMatch && !d?.cash_reviewed;

  return (
    <div className={"flex flex-col rounded-2xl bg-layer-3 " + (needsLook ? "ring-1 ring-danger/40" : "")}>
      <div className="flex cursor-pointer items-center gap-3 p-3" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)} onKeyDown={(e) => e.key === "Enter" && setOpen(!open)}>
        <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-layer-2 font-medium">{p.name.charAt(0)}</span>
          <span className="flex min-w-0 flex-col">
            <span className="flex flex-wrap items-center gap-2">
              <span className="truncate font-medium">{p.name}</span>
              {p.pending && (
                <Chip size="sm" color="warning" variant="flat">
                  Por aprobar
                </Chip>
              )}
              {late && (
                <Chip size="sm" color="warning" variant="flat">
                  {hoursMinutes(d!.late_min!)} tarde
                </Chip>
              )}
            </span>
            <span className={"truncate text-sm " + (needsLook ? "text-danger" : "text-soft-light")}>
              {SHIFT_MAP[p.shift]?.title} · {summary}
            </span>
          </span>
        </div>
        {/* The one action that matters now; everything else is inside. */}
        {needsLook && (
          <span onClick={(e) => e.stopPropagation()}>
            <Button size="sm" color="danger" variant="flat" onPress={review}>
              Revisado
            </Button>
          </span>
        )}
        <IconChevronDown className={"shrink-0 text-soft-light transition-transform " + (open ? "rotate-180" : "")} size={20} />
      </div>
      {open && <div className="flex flex-col gap-2 border-t border-soft-light/10 p-4">
      {d?.in_at && (
        <div className="flex flex-col gap-0.5 text-sm">
          <p>
            Llegó {to12h(d.arrival)}
            {late && <span className="text-warning"> · {hoursMinutes(d.late_min!)} tarde</span>}
            {d.leave ? ` · salió ${d.leave}` : " · aún no ha salido"}
          </p>
          <p className="text-soft-light">
            Llegó con {money(d.cash_in ?? 0)}
            {(d.expenses ?? []).length > 0 && ` · gastos: ${(d.expenses ?? []).map((e) => `${money(e.amount)} (${e.concept})`).join(", ")}`}
            {d.cash_out != null && ` · salió con ${money(d.cash_out)}`}
          </p>
          {!d.leave && (
            <p className="font-medium">
              Debería tener ahora: {money((d.cash_in ?? 0) - (d.expenses ?? []).reduce((t, e) => t + e.amount, 0))}
              <span className="font-normal text-soft-light"> (lo que trajo menos sus gastos)</span>
            </p>
          )}
          {noMatch && (
            <div className="flex flex-wrap items-center gap-2">
              <p className={d.cash_reviewed ? "text-soft-light" : "text-error"}>No cuadra: {cashDiffWords(d, money)}</p>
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
        (isAdmin && d?.in_at) && <Button size="sm" variant="light" className="self-start" onPress={() => setFixing(true)}>
          {d?.in_at ? "Corregir llegada, salida o gastos" : d ? "Agregar hora de llegada y dinero" : "Registrar llegada a mano"}
        </Button>
      )}

      {d?.in_at && isAdmin && (
        <Select variant="bordered" classNames={SELECT_FIELD}
          label="Turno que trabajó este día"
          description={(d.worked_shift ?? p.shift) === p.shift ? "Su turno de siempre." : "Distinto al suyo: ese día se paga con el sueldo de ese turno entre 30 (el propio de la persona, o el base)."}
          size="sm"
          selectedKeys={[d.worked_shift ?? p.shift]}
          disallowEmptySelection
          onSelectionChange={(k) => setWorked([...k][0] as Shift)}
        >
          {(["MORNING", "AFTERNOON", "FULL"] as Shift[]).map((k) => (
            <SelectItem key={k}>{SHIFT_MAP[k].title + (k === p.shift ? " (el suyo)" : "")}</SelectItem>
          ))}
        </Select>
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
          {isAdmin && !d?.in_at && d?.status !== "ABSENT" && (
            <Button size="sm" variant="flat" color="danger" onPress={() => setAbsence(true)}>
              No vino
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
        isAdmin && <Button size="sm" variant="light" className="self-start" onPress={() => setAdding(true)}>
          + Incidente, exaltación, bono o descuento
        </Button>
      )}
      </div>}
    </div>
  );
}

const WEEKDAYS = ["D", "L", "M", "M", "J", "V", "S"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** The days of the quincena that holds `date`, one tap each; the arrows move one quincena back or forward (never past today). */
function QuincenaStrip({ date, onPick, compact }: { date: string; onPick: (d: string) => void; compact?: boolean }) {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7);
  const half: 1 | 2 = +date.slice(8, 10) <= 15 ? 1 : 2;
  const today = caracasDay(new Date());
  const days = quincenaDates(y, m, half);
  const nextFirst = half === 2 ? quincenaDates(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1)[0] : quincenaDates(y, m, 2)[0];
  const move = (dir: -1 | 1) => {
    let ny = y, nm = m, nh = half + dir;
    if (nh === 0) { nh = 2; nm--; if (nm === 0) { nm = 12; ny--; } }
    if (nh === 3) { nh = 1; nm++; if (nm === 13) { nm = 1; ny++; } }
    const first = quincenaDates(ny, nm, nh as 1 | 2)[0];
    if (first <= today) onPick(first);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Button isIconOnly size="sm" variant="light" aria-label="Quincena anterior" onPress={() => move(-1)}>
          <IconChevronLeft size={20} />
        </Button>
        <p className="font-medium">
          {half === 1 ? "Primera" : "Segunda"} quincena de {MONTHS[m - 1]} {y}
        </p>
        <Button isIconOnly size="sm" variant="light" aria-label="Quincena siguiente" onPress={() => move(1)} isDisabled={nextFirst > today}>
          <IconChevronRight size={20} />
        </Button>
      </div>
      {!compact && <div className="flex gap-1 overflow-x-auto pb-1">
        {days.map((d) => {
          const on = d === date;
          const future = d > today;
          return (
            <button key={d} type="button" disabled={future} onClick={() => onPick(d)} aria-pressed={on}
              className={"flex min-w-12 flex-1 cursor-pointer flex-col items-center rounded-xl py-2 transition-colors " + (on ? "bg-primary text-primary-foreground" : "bg-layer-3 hover:bg-layer-3/70") + (future ? " cursor-not-allowed opacity-30" : "") + (d === today && !on ? " ring-1 ring-primary/50" : "")}>
              <span className="text-xs opacity-70">{WEEKDAYS[new Date(d + "T12:00:00").getDay()]}</span>
              <span className="text-lg font-medium">{+d.slice(8, 10)}</span>
            </button>
          );
        })}
      </div>}
    </div>
  );
}

type Cell = { s: Attendance["status"]; in: boolean; on: boolean; late: boolean; j: boolean; rv: boolean; lunch: boolean; ar?: string; ci?: number; ex?: number; en?: number; lo?: string; lk?: string; lv?: string };
type Sheet = { employees: { id: string; name: string; shift: Shift; pending: boolean; new_finger?: boolean }[]; days: Record<string, Record<string, Cell>> };

/** The attendance notebook on screen: one sheet per shift, people in rows, the days of the quincena in columns; the post fills the ticks. */
/** The icon of a day in the notebook (and its two small dots: late, money to review). */
function markIcon(c: Cell | undefined, size = 20) {
  if (!c) return null;
  if (c.s === "ABSENT") return c.j ? <IconFileCheck size={size} className="mx-auto text-warning" /> : <IconX size={size} className="mx-auto text-danger" />;
  if (c.s === "REST") return <IconMoon size={size} className="mx-auto text-soft-light" />;
  if (c.lunch) return <IconToolsKitchen2 size={size} className="mx-auto text-warning" />;
  if (c.on) return <IconClockHour4 size={size} className="mx-auto text-primary" />;
  return <IconCheck size={size} className="mx-auto text-success" />;
}

function Legend({ big }: { big?: boolean }) {
  const i = big ? 20 : 16;
  return (
    <div className={"flex flex-wrap items-center gap-x-5 gap-y-2 text-soft-light " + (big ? "text-sm" : "text-xs")}>
      <span className="flex items-center gap-1.5"><IconCheck size={i} className="text-success" /> Vino</span>
      <span className="flex items-center gap-1.5"><IconClockHour4 size={i} className="text-primary" /> En turno</span>
      <span className="flex items-center gap-1.5"><IconToolsKitchen2 size={i} className="text-warning" /> Almorzando</span>
      <span className="flex items-center gap-1.5"><IconX size={i} className="text-danger" /> Falta</span>
      <span className="flex items-center gap-1.5"><IconFileCheck size={i} className="text-warning" /> Falta justificada</span>
      <span className="flex items-center gap-1.5"><IconMoon size={i} /> Descanso</span>
      <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-warning" /> Llegó tarde</span>
      <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger" /> Dinero por revisar</span>
    </div>
  );
}

const SHIFT_SECTIONS: Shift[] = ["MORNING", "AFTERNOON", "FULL"];

/** The whole quincena in a roomy full-screen view: everyone, every day, by shift. Read only; tapping a day opens it. */
function FullQuincena({ sheet, dates, onOpen, onClose }: { sheet: Sheet; dates: string[]; onOpen: (id: string, d: string) => void; onClose: () => void }) {
  const today = caracasDay(new Date());
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  return (
    <Modal isOpen onClose={onClose} size="full" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-3">
          <span className="text-xl">Toda la quincena · del {dayLabel(dates[0])} al {dayLabel(dates[dates.length - 1])}</span>
          <Legend big />
        </ModalHeader>
        <ModalBody className="pb-6">
          <div className="overflow-auto rounded-2xl bg-layer-3">
            <table className="border-collapse text-center text-base">
              <thead>
                <tr className="text-soft-light">
                  <th className="sticky left-0 top-0 z-30 min-w-72 bg-layer-3 px-4 py-3 text-left font-normal">Empleado</th>
                  {dates.map((d) => (
                    <th key={d} className={"sticky top-0 z-20 min-w-14 bg-layer-3 px-1 py-2 font-normal " + (d === today ? "text-primary" : d > today ? "opacity-40" : "")}>
                      <span className="block text-xs">{WEEKDAYS[new Date(d + "T12:00:00").getDay()]}</span>
                      <span className="block text-base">{+d.slice(8, 10)}</span>
                    </th>
                  ))}
                  {["Días", "Faltas", "Tarde"].map((h) => (
                    <th key={h} className="sticky top-0 z-20 min-w-16 bg-layer-3 px-2 py-3 font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              {SHIFT_SECTIONS.map((sh) => {
                const group = sheet.employees.filter((e) => e.shift === sh);
                if (!group.length) return null;
                return (
                  <tbody key={sh}>
                    <tr>
                      <td colSpan={dates.length + 4} className="sticky left-0 bg-layer-2 px-4 py-2 text-sm font-medium">
                        Turno {SHIFT_MAP[sh].title.toLowerCase()} · {to12h(SHIFT_START[sh])} – {to12h(SHIFT_END[sh])} · {group.length} {group.length === 1 ? "persona" : "personas"}
                      </td>
                    </tr>
                    {group.map((e) => {
                      const mine = Object.values(sheet.days[e.id] ?? {});
                      return (
                        <tr key={e.id} className="border-t border-soft-light/10">
                          <td className="sticky left-0 z-10 truncate bg-layer-3 px-4 py-2 text-left font-medium capitalize">{e.name}</td>
                          {dates.map((d) => {
                            const c = sheet.days[e.id]?.[d];
                            const future = d > today;
                            const open = !future && (isAdmin || d === today || !!c);
                            return (
                              <td key={d} onClick={() => open && onOpen(e.id, d)} className={"relative h-14 p-0 " + (future ? "opacity-30 " : open ? "cursor-pointer hover:bg-layer-2 " : "") + (d === today ? "bg-primary/10" : "")}>
                                {markIcon(c, 26)}
                                {c?.late && <span className="absolute right-2 top-2 size-2 rounded-full bg-warning" />}
                                {c?.rv && <span className="absolute left-2 top-2 size-2 rounded-full bg-danger" />}
                              </td>
                            );
                          })}
                          <td className="px-2 font-medium">{mine.filter((c) => c.s === "PRESENT" || c.s === "WORKED_REST").length}</td>
                          <td className="px-2">{mine.filter((c) => c.s === "ABSENT").length}</td>
                          <td className="px-2">{mine.filter((c) => c.late).length}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

function Notebook({ sheet, shifts, date, branch, onOpen, onNote, onAct, onSaved }: { sheet: Sheet | null; shifts: Shift[] | null; date: string; branch: BusinessBranch; onOpen: (id: string, d: string) => void; onNote: (id: string) => void; onAct: (id: string, act: Act) => void; onSaved: () => void }) {
  const user = useAuthStore((st) => st.user);
  const isAdmin = !!user && rolesOf(user).includes("ADMIN");
  const dates = quincenaDates(+date.slice(0, 4), +date.slice(5, 7), +date.slice(8, 10) <= 15 ? 1 : 2);
  const today = caracasDay(new Date());
  // Row and column under the pointer are tinted so the eye can follow from a name to a day.
  const [hov, setHov] = useState<{ r: number; c: number } | null>(null);
  const [full, setFull] = useState(false);

  const everyone = (sheet?.employees ?? []).filter((e) => !shifts || shifts.includes(e.shift));
  const isToday = dates.includes(today);
  // The current quincena is worked from the "Hoy" column only (the whole quincena has its own view); another quincena shows its days in the grid.
  const gridDays = isToday ? [] : dates;
  // Money of an earlier day still to be reviewed: a button in "Hoy" that opens that day.
  const toReviewDays = (id: string) => Object.entries(sheet?.days[id] ?? {}).filter(([d, c]) => d < today && c.rv).map(([d]) => d).sort();
  // What is left to do today: who has not arrived and who is working. Tapping a count shows only those people.
  const [only, setOnly] = useState<"unmarked" | "active" | null>(null);
  const todayOf = (id: string) => sheet?.days[id]?.[today];
  const isActive = (id: string) => {
    const c = todayOf(id);
    return !!c && (c.on || c.lunch || c.rv);
  };
  const unmarked = isToday ? everyone.filter((e) => !todayOf(e.id)) : [];
  const active = isToday ? everyone.filter((e) => isActive(e.id)) : [];
  const people = only === "unmarked" ? unmarked : only === "active" ? active : everyone;
  const tint = (r: number, c: number) => (hov?.r === r && hov.c === c ? "bg-primary/30" : hov && (hov.r === r || hov.c === c) ? "bg-primary/15" : "");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {isToday && sheet && everyone.length > 0 && (
            <>
              <span className="text-sm text-soft-light">Hoy:</span>
              <Chip as="button" size="sm" variant={only === "unmarked" ? "solid" : "flat"} color={unmarked.length ? "warning" : "default"} className="cursor-pointer" onClick={() => setOnly(only === "unmarked" ? null : "unmarked")}>
                {unmarked.length === 1 ? "1 por llegar" : `${unmarked.length} por llegar`}
              </Chip>
              <Chip as="button" size="sm" variant={only === "active" ? "solid" : "flat"} color="primary" className="cursor-pointer" onClick={() => setOnly(only === "active" ? null : "active")}>
                {active.length === 1 ? "1 trabajando" : `${active.length} trabajando`}
              </Chip>
              {only && (
                <button type="button" className="text-xs text-soft-light underline" onClick={() => setOnly(null)}>
                  ver a todos
                </button>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" color="primary" variant="flat" startContent={<IconCalendarMonth size={18} />} isDisabled={!sheet} onPress={() => setFull(true)}>
            Ver toda la quincena
          </Button>
          <Popover placement="bottom-end">
            <PopoverTrigger>
              <Button isIconOnly size="sm" variant="flat" aria-label="Qué significa cada icono">
                <IconHelpCircle size={18} />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="max-w-sm p-4">
              <Legend />
            </PopoverContent>
          </Popover>
          <Button size="sm" variant="flat" onPress={() => window.print()}>
            Imprimir
          </Button>
        </div>
      </div>
      {sheet === null && <SheetSkeleton />}
      {sheet && everyone.length === 0 && <p className="text-sm text-soft-light">No hay nadie en esta lista.</p>}
      {sheet && everyone.length > 0 && people.length === 0 && <p className="text-sm text-soft-light">Nadie en este grupo ahora.</p>}
      {sheet && people.length > 0 && (
        <div className="overflow-x-auto rounded-2xl bg-layer-3">
          <table className="w-max min-w-full border-collapse text-center text-sm" onMouseLeave={() => setHov(null)}>
            <thead>
              <tr className="text-soft-light">
                <th className="sticky left-0 z-10 w-72 min-w-72 bg-layer-3 p-2 text-left font-normal">Empleado</th>
                <th className="w-full min-w-96 p-2 text-left font-normal print:hidden">Hoy</th>
                {gridDays.map((d, ci) => (
                  <th key={d} className={"min-w-10 p-1 font-normal " + (hov?.c === ci ? "bg-layer-2 text-light" : "")}>
                    {+d.slice(8, 10)}
                  </th>
                ))}
                <th className="min-w-12 p-1 font-normal">Días</th>
                <th className="min-w-12 p-1 font-normal">Faltas</th>
                <th className="min-w-12 p-1 font-normal">Tarde</th>
              </tr>
            </thead>
            <tbody>
              {people.map((e, ri) => {
                const mine = Object.values(sheet.days[e.id] ?? {});
                const rowOn = hov?.r === ri;
                return (
                  <tr key={e.id} className={"border-t border-soft-light/10 " + (rowOn ? "bg-primary/15" : ri % 2 ? "bg-layer-2" : "")}>
                    <td className={"sticky left-0 z-10 w-72 min-w-72 max-w-72 border-l-4 px-2 py-3 text-left " + SHIFT_TONE[e.shift].bar + " " + (rowOn ? "bg-primary/15" : ri % 2 ? "bg-layer-2" : "bg-layer-3")}>
                      <Tooltip content={e.name} placement="top-start" delay={200} closeDelay={0} classNames={{ content: "capitalize" }}>
                        <span className="block cursor-default truncate font-medium capitalize">
                          {e.name}
                          {e.pending && <span className="ml-2 text-xs font-normal text-warning">por aprobar</span>}
                          {e.new_finger && <span className="ml-2 text-xs font-normal text-primary">huella nueva hoy</span>}
                        </span>
                      </Tooltip>
                      <div className="mt-1 flex items-center gap-2">
                        {(!shifts || shifts.length > 1) && <span className={"shrink-0 rounded-full px-2 py-0.5 text-xs " + SHIFT_TONE[e.shift].pill}>{SHIFT_MAP[e.shift].title}</span>}
                        <button type="button" className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs text-soft-light hover:bg-layer-2 hover:text-light print:hidden" onClick={() => onNote(e.id)}>
                          <IconNotes size={14} /> + Anotación
                        </button>
                      </div>
                    </td>
                    <td className="p-1 text-left print:hidden">
                      <TodayCell p={e} c={todayOf(e.id)} isToday={isToday} branch={branch} onSaved={onSaved} onAct={onAct} />
                      {isToday && toReviewDays(e.id).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {toReviewDays(e.id).map((d) => (
                            <button key={d} type="button" className="flex items-center gap-1 rounded-full bg-danger/15 px-2 py-0.5 text-xs text-danger hover:bg-danger/25" onClick={() => onOpen(e.id, d)}>
                              <span className="size-1.5 rounded-full bg-danger" /> Dinero por revisar · {dayLabel(d)}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    {gridDays.map((d, ci) => {
                      const c = sheet.days[e.id]?.[d];
                      const open = isAdmin || d === today || !!c;
                      return (
                        <td key={d} onMouseEnter={() => open && setHov({ r: ri, c: ci })} onClick={() => open && onOpen(e.id, d)} className={"relative h-12 p-0 " + (open ? "cursor-pointer " : "") + tint(ri, ci)}>
                          {markIcon(c)}
                          {c?.late && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-warning" />}
                          {c?.rv && <span className="absolute left-1 top-1 size-1.5 rounded-full bg-danger" />}
                        </td>
                      );
                    })}
                    <td className="p-1 font-medium">{mine.filter((c) => c.s === "PRESENT" || c.s === "WORKED_REST").length}</td>
                    <td className="p-1">{mine.filter((c) => c.s === "ABSENT").length}</td>
                    <td className="p-1">{mine.filter((c) => c.late).length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {full && sheet && <FullQuincena sheet={sheet} dates={dates} onOpen={onOpen} onClose={() => setFull(false)} />}
    </div>
  );
}

/** Interim mode: the administrator records someone's arrival (hour now, the money they bring). */
function ArrivalPanel({ p, date, branch, onSaved, absent }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; absent: boolean }) {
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
const ARRIVAL_TITLE = { shift: "Hoy entra a otro turno", late: "Llegó tarde", outside: "Llegó fuera de horario" };

/** What is odd about an arrival, in plain words. */
function arrivalLines(ficha: Shift, arrival: string, a: ReturnType<typeof arrivalAnomaly>): string[] {
  const at = to12h(arrival);
  if (a.kind === "shift") return [`Llegó a las ${at}. Su turno es ${SHIFT_MAP[ficha].title.toLowerCase()}, pero a esta hora entra al turno ${SHIFT_MAP[a.worked].title.toLowerCase()}.`];
  if (a.kind === "outside") return [`Llegó a las ${at}, fuera de todos los turnos. Queda como tardanza de su turno (${SHIFT_MAP[ficha].title.toLowerCase()}).`];
  return [`Llegó a las ${at}, ${hoursMinutes(a.late)} después de las ${to12h(LATE_FROM[a.worked])}. Queda como tardanza.`];
}

/** A yellow box that says in plain words what is different today and asks for the reason, which stays in the record of the day. The shift is never chosen here: the system decides it. */
function AnomalyBox({ title, lines, note, onNote, required }: { title: string; lines: string[]; note: string; onNote: (v: string) => void; required: boolean }) {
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
function EndPanel({ p, d, busy, put }: { p: Person; d: NonNullable<Person["day"]>; busy: boolean; put: (patch: object) => Promise<boolean> }) {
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
  const nowOdd = judge(caracasTime(new Date())).odd;
  const at = asking !== null ? judge(asking) : null;
  // The money they leave with is counted here and measured against what they should have (came with − expenses): the app does the sum.
  const [count, setCount] = useState("");
  const expected = cashDay(d).expected;
  const counted = count === "" ? null : Number(count);
  const diff = counted === null ? null : counted - expected;
  const send = (odd: boolean) => put({ end_cash: counted ?? 0, ...(odd && why.trim() ? { exit_note: why.trim() } : {}) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-soft-light">Debería tener</span>
          <span className="font-medium">{money(expected)}</span>
        </div>
        <MoneyInput size="sm" variant="bordered" classNames={FIELD} label="Dinero con el que sale (pesos)" value={count} onValueChange={setCount} />
        {diff !== null && <p className={"text-sm font-medium " + (diff === 0 ? "text-success" : "text-danger")}>{diff === 0 ? "Cuadra" : diff > 0 ? `Le sobran ${money(diff)}` : `Le faltan ${money(-diff)}`}</p>}
      </div>
      <ExitPanel
        title={`Salida de ${p.name.split(" ")[0]}`}
        // the warning only shows once she has declared the exit by writing the money they leave with
        hint={counted !== null && nowOdd ? "Esta salida tiene una advertencia: la verás al marcarla." : "Cuenta su dinero y escríbelo: la app calcula la diferencia."}
        button="Marcar salida del local"
        warn={counted !== null && nowOdd}
        disabled={counted === null}
        busy={busy}
        onGo={() => {
          const now = caracasTime(new Date());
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
function ExpensesPanel({ p, busy, put }: { p: Person; busy: boolean; put: (patch: object) => Promise<boolean> }) {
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
function LunchPanel({ back, d, busy, put }: { back: boolean; d: NonNullable<Person["day"]>; busy: boolean; put: (patch: object) => Promise<boolean> }) {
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
function TimeOf12({ label, value, onChange }: { label: string; value: string; onChange: (hhmm: string) => void }) {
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

async function putDay(employee_id: string, date: string, patch: object) {
  const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id, date, ...patch }) });
  if (!res.ok) {
    toast.error((await res.json().catch(() => null))?.message ?? "No se pudo guardar");
    return false;
  }
  return true;
}

/** Expenses or exit of one person, each in its own small window (so saving one thing never makes the other wait). */
function ActWindow({ act, p, date, onSaved, onClose }: { act: "expenses" | "exit" | "lunch_out" | "lunch_back"; p: Person; date: string; onSaved: () => void; onClose: () => void }) {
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

function ExitPanel({ title, hint, button, busy, disabled, warn, onGo }: { title: string; hint: string; button: string; busy: boolean; disabled?: boolean; warn?: boolean; onGo: () => void }) {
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
function DaySummary({ p, date, branch, onSaved, readOnly, extra }: { p: Person; date: string; branch: BusinessBranch; onSaved: () => void; readOnly: boolean; extra?: React.ReactNode }) {
  const d = p.day;
  const [busy, setBusy] = useState(false);
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  const [fixing, setFixing] = useState(false);
  // The store administrator records only today; earlier days are read-only for her (the app admin can still fix them).
  const locked = readOnly || (!isAdmin && date !== caracasDay(new Date()));
  // Rare actions live together at the bottom, quiet, so the day and its one main action read first.
  const canFix = !isAdmin && !locked && !!d?.in_at;
  const footer = !fixing && (canFix || extra) ? (
    <div className="flex flex-col gap-2 border-t border-soft-light/10 pt-3">
      <p className="text-xs text-soft-light">Otras acciones</p>
      <div className="flex flex-wrap gap-2">
        {canFix && <Button size="sm" variant="flat" startContent={<IconPencil size={18} />} onPress={() => setFixing(true)}>Corregir llegada o salida</Button>}
        {extra}
      </div>
    </div>
  ) : null;
  if (!d?.in_at) return (
    <div className="flex flex-col gap-4">
      {locked ? <p className="rounded-2xl bg-layer-3 p-4 text-soft-light">{p.name} no tiene registro este día.</p> : <ArrivalPanel p={p} date={date} branch={branch} onSaved={onSaved} absent={d?.status === "ABSENT"} />}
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
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
        {d.status === "ABSENT" ? (
          <Row label="Estado" value={d.justified ? "Falta justificada" : "Falta sin justificar"} />
        ) : d.status === "REST" ? (
          <Row label="Estado" value="Descanso" />
        ) : (
          <>
            <Row label="Llegó" value={d.arrival ? `${to12h(d.arrival)}${lateAlert(d) ? ` · ${hoursMinutes(d.late_min!)} tarde` : ""}` : "sin hora"} />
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
            {d.leave && (
              <>
                <Row label="Salió" value={to12h(d.leave)} />
                {d.cash_out != null && <Row label="Dinero con el que salió" value={money(d.cash_out)} />}
                {d.cash_out != null && <Row label="Diferencia" value={cashDiffWords(d, money)} strong />}
              </>
            )}
          </>
        )}
        {d.note && <p className="text-sm text-soft-light">Nota: {d.note}</p>}
      </div>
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

/** Registers someone who is not in the system yet (name, surname, cédula, shift). They are paid the base of their shift. */
function NewEmployee({ branch, isOpen, onClose, onCreated }: { branch: BusinessBranch; isOpen: boolean; onClose: () => void; onCreated: (shift: Shift) => void }) {
  const [name, setName] = useState("");
  const [last, setLast] = useState("");
  const [doc, setDoc] = useState("");
  const [shift, setShift] = useState<Shift>("MORNING");
  const [inPayroll, setInPayroll] = useState(true);
  const [busy, setBusy] = useState(false);
  const canSkipPayroll = rolesOf(useAuthStore((st) => st.user) ?? { role: "CASHIER" }).includes("ADMIN");
  const save = async () => {
    setBusy(true);
    const res = await authFetch("/api/payroll/employee", { method: "POST", body: JSON.stringify({ branch, doc_number: doc, name, last_name: last, ...(inPayroll ? { shift } : { in_payroll: false }) }) });
    const data = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(data?.message ?? "No se pudo registrar");
    if (inPayroll) toast.success(`${name} registrado`);
    else if (data?.user_created) toast.success(`${name} registrado, con su usuario de cajera: entra con su cédula como clave`);
    else toast.warning(`${name} quedó registrado, pero no se creó su usuario: ${data?.message ?? "inténtalo con Crear usuario de cajera"}`);
    setName("");
    setLast("");
    setDoc("");
    if (inPayroll) onCreated(shift);
    setInPayroll(true);
    onClose();
  };
  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalContent>
        <ModalHeader>Registrar un empleado nuevo</ModalHeader>
        <ModalBody className="gap-3 pb-6">
          <div className="grid grid-cols-2 gap-2">
            <Input variant="bordered" classNames={FIELD} label="Nombre" value={name} onValueChange={setName} maxLength={60} />
            <Input variant="bordered" classNames={FIELD} label="Apellido" value={last} onValueChange={setLast} maxLength={60} />
          </div>
          <MoneyInput variant="bordered" classNames={FIELD} label="Cédula" value={doc} onValueChange={(v) => setDoc(v.slice(0, 9))} />
          {inPayroll && (
            <Tabs aria-label="Turno" selectedKey={shift} onSelectionChange={(k) => setShift(k as Shift)} variant="solid" fullWidth classNames={{ tabList: "w-full", tab: "h-14 flex-1 cursor-pointer px-0", tabContent: "w-full text-center" }}>
              {(["MORNING", "AFTERNOON", "FULL"] as Shift[]).map((k) => (
                <Tab key={k} title={<span className="flex flex-col leading-tight"><span>{SHIFT_MAP[k].title}</span><span className="text-xs font-normal opacity-70">{SHIFT_HOURS[k]}</span></span>} />
              ))}
            </Tabs>
          )}
          {canSkipPayroll && (
            <Switch isSelected={inPayroll} onValueChange={setInPayroll} size="sm">
              <span className="text-sm">¿Incluir en la nómina?</span>
            </Switch>
          )}
          <Button color="primary" size="lg" isLoading={busy} isDisabled={!name.trim() || !last.trim() || doc.length < 5} onPress={save}>
            {inPayroll ? "Registrar" : "Registrar y crear usuario"}
          </Button>
          <p className="text-xs text-soft-light">
            {inPayroll
              ? "Queda registrado en el turno que elijas."
              : "Solo cobra en caja: no aparece en asistencia, pagos ni quincenas. Se le crea su usuario de cajera, que entra con su cédula como clave."}
          </p>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

/** What the notebook looks like while it loads: the shape of a table, not a word, so the page does not jump when the rows arrive. */
function SheetSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-3" aria-label="Cargando el cuaderno">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 animate-pulse" style={{ animationDelay: `${i * 100}ms` }}>
          <div className="h-9 w-40 shrink-0 rounded-xl bg-layer-2" />
          <div className="h-9 flex-1 rounded-xl bg-layer-2" />
        </div>
      ))}
    </div>
  );
}

const createCashierUser = async (employeeId: string) => {
  const res = await authFetch("/api/payroll/employee/user", { method: "POST", body: JSON.stringify({ employee_id: employeeId }) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo crear el usuario"), false;
  return true;
};

/** Gives an employee their own cashier login (their cédula is the first password), so nobody has to charge with a shared user. Only people without one are listed. */
function NewCashierUser({ branch, isOpen, onClose }: { branch: BusinessBranch; isOpen: boolean; onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setPeople(null);
    setId("");
    authFetch(`/api/payroll/day?branch=${branch}&date=${caracasDay(new Date())}`)
      .then((r) => r.json())
      .then((d) => setPeople(d?.success ? (d.employees as Person[]).filter((p) => !p.has_user && !p.pending) : []))
      .catch(() => setPeople([]));
  }, [isOpen, branch]);
  const create = async () => {
    setBusy(true);
    const ok = await createCashierUser(id);
    setBusy(false);
    if (!ok) return;
    toast.success(`Usuario creado para ${people?.find((p) => p.id === id)?.name}: entra con su cédula como clave`);
    onClose();
  };
  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalContent>
        <ModalHeader>Crear usuario de cajera</ModalHeader>
        <ModalBody className="gap-3 pb-6">
          {people === null ? (
            <div className="h-14 animate-pulse rounded-2xl bg-layer-3" />
          ) : people.length === 0 ? (
            <p className="text-sm text-soft-light">Todos los empleados de esta tienda ya tienen usuario.</p>
          ) : (
            <Select variant="bordered" classNames={SELECT_FIELD} label="Empleado" placeholder="Elige a quién" selectedKeys={id ? [id] : []} onSelectionChange={(k) => setId(String([...k][0] ?? ""))}>
              {people.map((p) => <SelectItem key={p.id}>{p.name}</SelectItem>)}
            </Select>
          )}
          <Button color="primary" size="lg" isLoading={busy} isDisabled={!id} onPress={create}>
            Crear usuario
          </Button>
          <p className="text-xs text-soft-light">Entra con su nombre en la lista y su cédula como clave.</p>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

/** In a person's window: the same action as the sheet's button, for someone who has no user yet. */
function CreateUserButton({ p, onDone }: { p: Person; onDone: () => void }) {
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
function TerminateButton({ p, onDone }: { p: Person; onDone: () => void }) {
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
function ModalSummaryTitle({ name }: { name: string }) {
  return <p className="text-xl font-medium">{name}</p>;
}

function DayModal({ target, readOnly, preload, branch, onClose, onSaved }: { target: { id: string; date: string; act?: Act } | null; readOnly: boolean; preload: string; branch: BusinessBranch; onClose: () => void; onSaved: () => void }) {
  const user = useAuthStore((st) => st.user);
  const isAdmin = !!user && rolesOf(user).includes("ADMIN");
  // The request brings the whole day, so it is kept per date: opening another person of the same day is instant; saving refreshes it.
  const [day, setDay] = useState<{ date: string; people: Person[] } | null>(null);
  const date = target?.date ?? preload;
  // What the last load answered: a window never opens on a snapshot taken before the person arrived or before their last change.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const openKey = target ? `${target.id}:${target.act ?? ""}:${target.date}` : null;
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
  if (target?.act === "expenses" || target?.act === "exit" || target?.act === "lunch_out" || target?.act === "lunch_back") {
    // the window opens when the day has loaded (a moment); the list inside follows each save
    return person && loadedFor === openKey ? <ActWindow act={target.act} p={person} date={target.date} onSaved={() => { load(); onSaved(); }} onClose={onClose} /> : null;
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
        <ModalBody className="pb-6">
          {target && person ? (
            <>
              <DaySummary key={JSON.stringify(person.day)} readOnly={readOnly} p={person} date={target.date} branch={branch} onSaved={() => { load(); onSaved(); }} extra={!person.has_user && !person.pending ? <CreateUserButton p={person} onDone={load} /> : undefined} />
              {!readOnly && <TerminateButton p={person} onDone={() => { onSaved(); onClose(); }} />}
              {isAdmin && (
                <PersonRow
                  key={person.id + (person.day?.status ?? "") + (person.day?.corrections?.length ?? 0) + person.events.length + (person.day?.cash_reviewed ? "r" : "")}
                  p={person}
                  date={target.date}
                  branch={branch}
                  onSaved={() => { load(); onSaved(); }}
                />
              )}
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

/** Today's pending people of a shift, marked in one tap each without opening anything: the money they come with + ✓, or ✗ if they did not come. */
/**
 * The "Hoy" cell of a row of the notebook: what can be done with this person right now, by their state. Everything of the day is here, in the row of the person:
 * not arrived (money they bring, arrived, did not come), working (expenses, lunch, exit) or done. Nothing else on the screen does these things.
 */
/** What happened today, only what matters: arrival (yellow if late), expenses, a finished lunch, the exit. */
function TodayLine({ c }: { c: Cell }) {
  const bits: React.ReactNode[] = [];
  if (c.ar) bits.push(<span key="a" className={c.late ? "text-warning" : ""}>Llegó {to12h(c.ar)}</span>);
  if (c.ex) bits.push(<span key="e">Gastos {money(c.ex)}</span>);
  if (c.lo && c.lk) bits.push(<span key="l">Almorzó {to12h(c.lo)} – {to12h(c.lk)}</span>);
  if (c.lv) bits.push(<span key="s">Salió {to12h(c.lv)}</span>);
  if (!bits.length) return null;
  return <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-soft-light">{bits}</div>;
}

function TodayCell({ p, c, isToday, branch, onSaved, onAct }: { p: { id: string; name: string; shift: Shift }; c?: Cell; isToday: boolean; branch: BusinessBranch; onSaved: () => void; onAct: (id: string, act: Act) => void }) {
  const [cash, setCash] = useState("");
  const isAdmin = !!useAuthStore((st) => st.user && rolesOf(st.user).includes("ADMIN"));
  // An arrival that is not normal (another shift, late, outside every shift) opens a window first: the hour is frozen when it opens, and the reason is required.
  const [asking, setAsking] = useState<{ id: string; at: string; edit?: boolean; edited?: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // "No vino" is never one tap: a window asks first and takes an optional reason for the app admin.
  const [absentFor, setAbsentFor] = useState<string | null>(null);
  const [absentNote, setAbsentNote] = useState("");
  const date = caracasDay(new Date());
  const shift = p.shift;
  const send = async (body: object) => {
    setBusy(true);
    const res = await authFetch("/api/payroll/day", { method: "PUT", body: JSON.stringify({ employee_id: p.id, branch, date, ...body }) });
    setBusy(false);
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.message ?? "No se pudo guardar");
    onSaved();
  };
  const arrive = () => {
    const at = caracasTime(new Date());
    if (!arrivalAnomaly(shift, at).kind) return send({ correct: { arrival: at, cash_in: Number(cash) || 0 } });
    setNote("");
    setAsking({ id: p.id, at });
  };
  const anomaly = asking ? arrivalAnomaly(shift, asking.at) : null;
  // Another arrival hour than "now": people arrive before she can write it down. An hour well before now needs her reason; a future one is refused.
  const behind = asking ? minutesOfDay(caracasTime(new Date())) - minutesOfDay(asking.at || caracasTime(new Date())) : 0;
  const backdated = !!asking?.edit && behind > BACKDATED_ARRIVAL_MIN;
  const future = !!asking?.edit && behind < -3 && !isAdmin;

  let body: React.ReactNode;
  if (!isToday) body = <span className="text-soft-light">—</span>;
  else if (!c) {
    body = (
      <div className="flex items-center gap-2">
        <MoneyInput size="sm" variant="bordered" className="w-44" classNames={{ inputWrapper: "border-soft-light/25 bg-transparent data-[hover=true]:border-soft-light/50" }} aria-label="Dinero inicial" placeholder="Dinero inicial" value={cash} onValueChange={setCash} />
        <Button size="sm" color="success" variant="flat" startContent={<IconCheck size={18} />} isLoading={busy} onPress={arrive} aria-label={"Llegó " + p.name}>
          Llegó
        </Button>
        <Tooltip content="Llegó a otra hora">
          <Button isIconOnly size="sm" variant="light" aria-label={"Llegó antes: " + p.name} isDisabled={busy} onPress={() => { setNote(""); setAsking({ id: p.id, at: caracasTime(new Date()), edit: true }); }}>
            <IconClockHour4 size={20} />
          </Button>
        </Tooltip>
        <Button size="sm" color="danger" variant="light" startContent={<IconX size={18} />} isDisabled={busy} onPress={() => { setAbsentNote(""); setAbsentFor(p.id); }} aria-label={"No vino " + p.name}>
          No vino
        </Button>
      </div>
    );
  } else if (c.s === "ABSENT") body = <span className="text-danger">No vino</span>;
  else if (c.s === "REST") body = <span className="text-soft-light">Descanso</span>;
  else if (c.on || c.lunch || c.rv) {
    const doing = c.lunch ? "Almorzando" : c.on ? "En turno" : "Dinero por revisar";
    const action = c.on ? "Gastos y salida" : "Revisar dinero";
    body = (
      <div className="flex items-center gap-3">
        <Chip size="sm" variant="flat" color={c.rv && !c.on && !c.lunch ? "danger" : c.lunch ? "warning" : "primary"}>
          {doing}
        </Chip>
        <div className="min-w-0 flex-1">
          <TodayLine c={c} />
        </div>
        {c.on && !c.lunch && !c.lo && mayLunch(p.shift as Shift, c.ar) && (
          <Tooltip content="Fue a almorzar">
            <Button isIconOnly size="sm" variant="light" aria-label={"Fue a almorzar: " + p.name} isLoading={busy} onPress={() => onAct(p.id, "lunch_out")}>
              <IconToolsKitchen2 size={20} />
            </Button>
          </Tooltip>
        )}
        {c.lunch && (
          <Button size="sm" color="warning" startContent={<IconToolsKitchen2 size={18} />} onPress={() => onAct(p.id, "lunch_back")}>
            Volvió de almorzar
          </Button>
        )}
        {!c.lunch && c.on && (
          <>
            <Button size="sm" variant="light" startContent={<IconCash size={18} />} onPress={() => onAct(p.id, "expenses")}>
              Dinero
            </Button>
            <Button size="sm" variant="flat" color="danger" onPress={() => onAct(p.id, "exit")}>
              Salida
            </Button>
          </>
        )}
        {!c.lunch && !c.on && (
          <Button size="sm" variant="flat" color="danger" onPress={() => onAct(p.id, "review")}>
            {action}
          </Button>
        )}
      </div>
    );
  } else body = <div className="flex items-center gap-4"><span className="text-soft-light">Ya salió</span><TodayLine c={c} /></div>;

  return (
    <>
      {body}
      <Modal isOpen={absentFor !== null} onClose={() => setAbsentFor(null)} placement="center" size="lg">
        <ModalContent>
          <ModalHeader>{p.name}</ModalHeader>
          <ModalBody className="gap-5 px-6 pb-8">
            <p className="text-base">¿Marcar que no vino hoy?</p>
            <Input variant="bordered" classNames={FIELD} label="Motivo para la administradora (opcional)" placeholder="Ej.: avisó que estaba enferma, no avisó…" value={absentNote} onValueChange={setAbsentNote} maxLength={300} />
            <div className="flex gap-2">
              <Button
                color="danger"
                size="lg"
                className="flex-1 font-medium"
                isLoading={busy}
                onPress={async () => {
                  if (!absentFor) return;
                  await send({ status: "ABSENT", justified: false, paid: false, note: absentNote.trim() });
                  setAbsentFor(null);
                }}
              >
                Sí, no vino
              </Button>
              <Button size="lg" variant="flat" onPress={() => setAbsentFor(null)}>
                Cancelar
              </Button>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
      <Modal isOpen={asking !== null} onClose={() => setAsking(null)} placement="center" size="xl">
        <ModalContent>
          <ModalHeader>{p.name}</ModalHeader>
          <ModalBody className="gap-6 px-6 pb-8">
            {asking?.edit && <Input variant="bordered" classNames={FIELD} type="time" label="Hora de llegada" value={asking.at} onValueChange={(v) => setAsking({ ...asking, at: v, edited: true })} />}
            {future && <p className="text-sm text-danger">La hora de llegada no puede ser futura.</p>}
            {asking && (anomaly?.kind || backdated) && <AnomalyBox title={anomaly?.kind ? ARRIVAL_TITLE[anomaly.kind] : "Hora anterior a la de ahora"} lines={[...(anomaly?.kind ? arrivalLines(shift, asking.at, anomaly) : []), ...(backdated ? [`Ahora son las ${to12h(caracasTime(new Date()))} y marcas la llegada a las ${to12h(asking.at)}.`] : [])]} note={note} onNote={setNote} required={!isAdmin} />}
            <div className="flex gap-2">
              <Button
                color="primary"
                size="lg"
                className="flex-1 font-medium"
                isLoading={busy}
                isDisabled={!asking?.at || future || (!isAdmin && !!(anomaly?.kind || backdated) && !note.trim())}
                onPress={async () => {
                  if (!asking) return;
                  await send({ correct: { arrival: asking.edit && !asking.edited ? caracasTime(new Date()) : asking.at, cash_in: Number(cash) || 0, ...((anomaly?.kind || backdated) && note.trim() ? { arrival_note: note.trim() } : {}) } });
                  setAsking(null);
                }}
              >
                Registrar llegada
              </Button>
              <Button size="lg" variant="flat" onPress={() => setAsking(null)}>
                Cancelar
              </Button>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}

/** What comes out of the printer: plain black on white, landscape, one page per shift like the paper notebook. Only visible when printing. */
function PrintSheet({ sheet, dates, branch }: { sheet: Sheet | null; dates: string[]; branch: BusinessBranch }) {
  const mark = (c?: Cell) => (!c ? "" : c.s === "ABSENT" ? (c.j ? "J" : "X") : c.s === "REST" ? "D" : c.late ? "✓ t" : "✓");
  return (
    <div className="hidden bg-white text-black print:block">
      <style>{"@media print { @page { size: landscape; margin: 12mm; } }"}</style>
      {(["MORNING", "AFTERNOON", "FULL"] as Shift[]).map((sh) => {
        const people = (sheet?.employees ?? []).filter((e) => e.shift === sh);
        return (
          <section key={sh} className="break-after-page text-sm last:break-after-auto">
            <h1 className="text-lg font-bold">
              Asistencia · {BUSINESS_BRANCH_MAP[branch]?.title} · {SHIFT_MAP[sh].title} ({SHIFT_HOURS[sh]})
            </h1>
            <p className="mb-3 text-xs">
              Quincena del {dates[0].slice(8)} al {dates[dates.length - 1].slice(8)} de {new Date(dates[0] + "T12:00:00").toLocaleDateString("es-VE", { month: "long", year: "numeric" })} · ✓ vino · t llegó tarde · X falta · J falta justificada · D descanso
            </p>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="border border-black p-1 text-left">Empleado</th>
                  {dates.map((d) => (
                    <th key={d} className="w-9 border border-black p-1">{+d.slice(8)}</th>
                  ))}
                  {["Días", "Faltas", "Tarde"].map((t) => (
                    <th key={t} className="w-12 border border-black p-1">{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap border border-black p-1">{e.name}</td>
                    {dates.map((d) => (
                      <td key={d} className="border border-black p-1 text-center">{mark(sheet?.days[e.id]?.[d])}</td>
                    ))}
                    {(() => {
                      const mine = Object.values(sheet?.days[e.id] ?? {});
                      return [mine.filter((c) => c.s === "PRESENT" || c.s === "WORKED_REST").length, mine.filter((c) => c.s === "ABSENT").length, mine.filter((c) => c.late).length].map((n, i) => (
                        <td key={i} className="border border-black p-1 text-center font-medium">{n}</td>
                      ));
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

export default function DayPage() {
  const branch = useParams().branch as BusinessBranch;
  const asked = useSearchParams().get("date");
  const [date, setDate] = useState(() => (asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : caracasDay(new Date())));
  // Two views only: the people who can arrive at this hour, and everyone. Until the first afternoon arrivals Mañana and Completo come in together (7:20); after that, Tarde.
  const [tab, setTab] = useState<"NOW" | "ALL">("NOW");
  const [clock, setClock] = useState("");
  useEffect(() => {
    const tick = () => setClock(caracasTime(new Date()));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  const afternoon = clock >= AFTERNOON_FROM;
  const arriving: Shift[] = afternoon ? ["AFTERNOON"] : ["MORNING", "FULL"];
  const shifts: Shift[] | null = tab === "NOW" ? arriving : null;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [picked, setPicked] = useState<{ id: string; date: string; act?: Act } | null>(null);
  const [adding, setAdding] = useState(false);
  const [cashierUser, setCashierUser] = useState(false);
  const [noteFor, setNoteFor] = useState<string | null>(null);

  const dates = quincenaDates(+date.slice(0, 4), +date.slice(5, 7), +date.slice(8, 10) <= 15 ? 1 : 2);
  const from = dates[0];
  const to = dates[dates.length - 1];
  const load = useCallback(async () => {
    const res = await authFetch(`/api/payroll/sheet?branch=${branch}&from=${from}&to=${to}`);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error("No se pudo cargar el cuaderno");
    setSheet(data);
  }, [branch, from, to]);
  useEffect(() => {
    setSheet(null);
    load();
  }, [load]);

  const toReview = (sheet?.employees ?? []).filter((e) => (!shifts || shifts.includes(e.shift)) && Object.values(sheet?.days[e.id] ?? {}).some((c) => c.rv)).length;
  return (
    <>
    <PrintSheet sheet={sheet} dates={dates} branch={branch} />
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5 print:hidden">
      <div className="flex items-center justify-between gap-2">
        <CardTitle Icon={IconHours24} title="Nómina · cuaderno de asistencia" />
        <div className="flex gap-2 print:hidden">
          <Button size="sm" variant="flat" startContent={<IconUserPlus size={18} />} onPress={() => setAdding(true)}>
            Registrar empleado
          </Button>
          <Button size="sm" variant="flat" startContent={<IconUserPlus size={18} />} onPress={() => setCashierUser(true)}>
            Crear usuario de cajera
          </Button>
        </div>
      </div>
      <QuincenaStrip date={date} onPick={setDate} compact />
      <Tabs aria-label="Quién" selectedKey={tab} onSelectionChange={(k) => setTab(k as "NOW" | "ALL")} variant="solid" fullWidth classNames={{ base: "w-full", tabList: "w-full", tab: "h-14 flex-1 cursor-pointer px-0", tabContent: "w-full text-center" }}>
        <Tab
          key="NOW"
          title={
            <span className="flex flex-col items-center leading-tight">
              <span>{arriving.map((k) => SHIFT_MAP[k].title).join(" y ")}</span>
              <span className="text-xs font-normal opacity-70">Entran a las {to12h(SHIFT_START[arriving[0]])}</span>
            </span>
          }
        />
        <Tab key="ALL" title={<span className="flex flex-col items-center leading-tight"><span>Todos</span><span className="text-xs font-normal opacity-70">{sheet ? `${sheet.employees.length} personas` : "\u00a0"}</span></span>} />
      </Tabs>
      {toReview > 0 && (
        <Chip color="danger" variant="flat">
          {toReview} con dinero por revisar
        </Chip>
      )}
      <Notebook sheet={sheet} shifts={shifts} date={date} branch={branch} onOpen={(id, d) => setPicked({ id, date: d })} onNote={setNoteFor} onAct={(id, act) => setPicked({ id, date: caracasDay(new Date()), act })} onSaved={load} />
      {noteFor && sheet && <NoteModal branch={branch} minDate={from} date={date > caracasDay(new Date()) ? caracasDay(new Date()) : date} people={sheet.employees.map((p) => ({ id: p.id, name: p.name }))} initialId={noteFor} onClose={() => setNoteFor(null)} onSaved={load} />}
      <NewCashierUser branch={branch} isOpen={cashierUser} onClose={() => setCashierUser(false)} />
      <NewEmployee branch={branch} isOpen={adding} onClose={() => setAdding(false)} onCreated={() => { setTab("ALL"); load(); }} />
      <DayModal target={picked} readOnly={!picked?.act} preload={caracasDay(new Date())} branch={branch} onClose={() => setPicked(null)} onSaved={load} />
    </div>
    </>
  );
}
