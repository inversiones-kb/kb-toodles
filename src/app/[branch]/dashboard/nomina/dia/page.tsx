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
import { arrivalAnomaly, mayLunch, caracasTime, to12h, SHIFT_START, BACKDATED_ARRIVAL_MIN, minutesOfDay, quincenaDates, SHIFT_HOURS, AFTERNOON_FROM, dayLabel } from "@/utils/payroll";
import { Button, Chip, Input, Modal, ModalBody, ModalContent, ModalHeader, Popover, PopoverContent, PopoverTrigger, Select, SelectItem, Switch, Tab, Tabs, Tooltip } from "@heroui/react";
import { IconCash, IconCheck, IconChevronLeft, IconChevronRight, IconClockHour4, IconFileCheck, IconHelpCircle, IconHours24, IconMoon, IconNotes, IconToolsKitchen2, IconUserPlus, IconX } from "@tabler/icons-react";
import { today } from "@internationalized/date";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/app/context/AuthProvider";
import { rolesOf } from "@/types/user.types";
import { createCashierUser, Person, money, Act, ARRIVAL_TITLE, arrivalLines, AnomalyBox, DayModal } from "@/components/payroll/DayModal";

// The notebook, on screen: for each person of the store, what the attendance post recorded that day and what the admin decides
// (present, absence with or without justification, rest). An absence is unjustified, and takes the day off the pay, unless justified here.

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
type Sheet = { employees: { id: string; name: string; shift: Shift; pending: boolean; new_finger?: boolean }[]; days: Record<string, Record<string, Cell>>; open?: { id: string; name: string; date: string; arrival: string | null }[] };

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

function Notebook({ sheet, shifts, date, branch, onOpen, onNote, onAct, onSaved }: { sheet: Sheet | null; shifts: Shift[] | null; date: string; branch: BusinessBranch; onOpen: (id: string, d: string) => void; onNote: (id: string) => void; onAct: (id: string, act: Act) => void; onSaved: () => void }) {
  const user = useAuthStore((st) => st.user);
  const isAdmin = !!user && rolesOf(user).includes("ADMIN");
  const dates = quincenaDates(+date.slice(0, 4), +date.slice(5, 7), +date.slice(8, 10) <= 15 ? 1 : 2);
  const today = caracasDay(new Date());
  // Row and column under the pointer are tinted so the eye can follow from a name to a day.
  const [hov, setHov] = useState<{ r: number; c: number } | null>(null);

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
      {!!sheet?.open?.length && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl bg-danger/15 p-4 text-danger">
          <p className="font-medium">{sheet.open.length === 1 ? "Un turno quedó sin cerrar" : `${sheet.open.length} turnos quedaron sin cerrar`}: nadie registró la salida.</p>
          {sheet.open.map((o) => (
            <div key={o.id + o.date} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-layer-2 px-3 py-2 text-foreground">
              <span>
                <span className="font-medium">{o.name}</span> · {dayLabel(o.date)}
                {o.arrival && ` · llegó ${to12h(o.arrival)}`}
              </span>
              <Button size="sm" color="danger" onPress={() => setPicked({ id: o.id, date: o.date, act: "exit" })}>
                Cerrar turno
              </Button>
            </div>
          ))}
        </div>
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
