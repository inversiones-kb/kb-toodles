"use client";

import { MoneyInput } from "@/components/forms/MoneyInput";
import { DayModal } from "@/components/payroll/DayModal";
import { SHIFT_TONE } from "@/components/payroll/shift-tone";
import { authFetch } from "@/lib/auth-fetch";
import type { Line } from "@/lib/payroll-period";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { SHIFT_MAP, type Shift } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { isNoteKind, NOTE_KINDS, NOTE_ORDER, type NoteKind } from "@/utils/payroll-notes";
import { payRows, payText, toPay } from "@/utils/pay-explain";
import { dayLabel, FIRST_QUINCENA, hasData, quincenaDates, quincenaIndex } from "@/utils/payroll";
import { Button, Chip, Input, Modal, ModalBody, ModalContent, ModalHeader, Select, SelectItem, Tab, Tabs } from "@heroui/react";
import { IconArrowNarrowLeft, IconCheck, IconChevronDown, IconChevronLeft, IconCornerDownRight, IconChevronRight, IconClockHour4, IconCopy, IconFileCheck, IconMoon, IconPrinter, IconReportMoney, IconSearch, IconUserOff, IconX } from "@tabler/icons-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

// The quincena of the store as a notebook sheet: one row per person, one column per day, then the money. Closing it saves the amounts as they are;
// it is not possible while there are days nobody marked. Tapping a row opens its detail, where bonuses and deductions are noted.

type Answer = { lines: Line[]; noSalary: string[]; closed: { at: string; total: number; lines: Line[] } | null; noData?: boolean };
const FIRST_MONTH = `${FIRST_QUINCENA.year}-${String(FIRST_QUINCENA.month).padStart(2, "0")}`;
const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);
const short = (date: string) => dayLabel(date);
const TYPE: Record<string, string> = { INCIDENT: "Incidente", PRAISE: "Exaltación", BONUS: "Bono", DEDUCTION: "Descuento", ADVANCE: "Adelanto", NOTE: "Nota", PERMISSION: "Permiso", BONUS_SUGGESTION: "Sugerencia de bono" };
/** Lowercase without accents, so "maria" finds "María". */
const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const KIND_COLOR: Record<NoteKind, "warning" | "success" | "danger" | "primary"> = { JUSTIFICATION_SUGGESTION: "warning", BONUS_SUGGESTION: "success", INCIDENT: "danger", PRAISE: "primary" };
/** The store administrator's notes of a person, and the most important kind among them (to color the mark in the sheet). */
const notesOf = (l: Line) => {
  const kinds = l.events.filter((e) => !e.reviewed_at).map((e) => e.type).filter(isNoteKind); // reviewed ones no longer call for attention
  return { n: kinds.length, top: NOTE_ORDER.find((k) => kinds.includes(k)) };
};
const SHIFT_ORDER: Shift[] = ["MORNING", "AFTERNOON", "FULL"];
/** What is left of the net once the base, the bonuses and the deductions are taken out: absences, other-shift days and extra rest days. */
const adjust = (l: Line) => l.net - l.base - l.bonuses + l.deductions + (l.advances ?? 0);
const sum = (ls: Line[], f: (l: Line) => number) => ls.reduce((s, l) => s + f(l), 0);

/** "2026-12" -> "Diciembre 2026". */
const monthLabel = (key: string) => {
  const label = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1)).toLocaleDateString("es-VE", { month: "long", year: "numeric", timeZone: "UTC" });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** One day of one person in the sheet: what happened, or an empty (highlighted) box when nobody marked it. */
function Cell({ l, date, today }: { l: Line; date: string; today: string }) {
  // Before they were hired or after their contract ended: no mark can exist, so the box stays empty and muted (not "unmarked").
  const before = !!l.start && date < l.start;
  if (before || (l.left && l.end && date > l.end)) {
    const why = before ? "Aún no trabajaba aquí" : "Ya no trabajaba aquí";
    return <span className="mx-auto block h-5 w-5 rounded bg-light/10" title={why} aria-label={why} />;
  }
  if (l.left && date === l.end) return <span className="relative mx-auto flex h-5 items-center justify-center"><CellMark l={l} date={date} today={today} /><IconUserOff size={10} className="absolute -right-3 -top-1 text-soft-light" aria-label="Último día" /></span>;
  return <CellMark l={l} date={date} today={today} />;
}

function CellMark({ l, date, today }: { l: Line; date: string; today: string }) {
  switch (l.marks?.[date]) {
    case "P":
      return <IconCheck size={16} className="mx-auto text-success" aria-label="Vino" />;
    case "S":
    {
      // Which shift they worked that day, in a letter under the clock: M mañana, T tarde, C completo.
      const sh = l.partials?.find((x) => x.date === date)?.shift;
      const name = sh === "MORNING" ? "turno mañana" : sh === "AFTERNOON" ? "turno tarde" : sh === "FULL" ? "turno completo" : "otro turno";
      return (
        <span className="mx-auto flex flex-col items-center leading-none" title={"Trabajó " + name} aria-label={"Trabajó " + name}>
          <IconClockHour4 size={14} className="text-primary" />
          <span className="text-[9px] font-semibold text-primary">{sh === "MORNING" ? "M" : sh === "AFTERNOON" ? "T" : sh === "FULL" ? "C" : "?"}</span>
        </span>
      );
    }
    case "W":
      return <IconCheck size={16} className="mx-auto text-primary" aria-label="Trabajó su descanso" />;
    case "A":
      // An unjustified absence is the admin's to decide: ring it so it is found at a glance.
      return <span className="mx-auto flex h-6 w-6 items-center justify-center rounded-md ring-1 ring-danger/70" title="Falta sin justificar: toca para decidir"><IconX size={16} className="text-danger" aria-label="Falta" /></span>;
    case "J":
      return <IconFileCheck size={16} className="mx-auto text-warning" aria-label="Falta justificada" />;
    case "R":
      return <IconMoon size={16} className="mx-auto text-soft-light" aria-label="Descanso" />;
    default:
      // A day still to come is not "unmarked"; a past one is, and it blocks closing.
      return date > today ? <span className="text-soft-light/30">·</span> : <span className="mx-auto block h-5 w-5 rounded bg-warning/30" aria-label="Sin marcar" />;
  }
}

/** One concept of the net: its name (and the days it comes from, small) on the left, its amount on the right. */
function NetLine({ label, sub, value, tone }: { label: string; sub?: string; value: string; tone?: "success" | "error" }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p>{label}</p>
        {sub && <p className="text-xs text-soft-light">{sub}</p>}
      </div>
      <span className={"tabular-nums " + (tone === "success" ? "text-success" : tone === "error" ? "text-error" : "")}>{value}</span>
    </div>
  );
}

/** The detail of one person: how the net is made, what is unmarked, and the shortcut to note a bonus or a deduction (saved with today's date, or the nearest day of the quincena). */
function Detail({ l, branch, from, to, closed, onClose, onChanged, onDay }: { l: Line; branch: string; from: string; to: string; closed: boolean; onClose: () => void; onChanged: () => void; onDay: (date: string) => void }) {
  const [adding, setAdding] = useState<"BONUS" | "DEDUCTION" | "ADVANCE" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [fromSuggestion, setFromSuggestion] = useState<string | null>(null); // the suggestion a bonus comes from: reviewed once given
  const [showReviewed, setShowReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  // Only days that already happened can be "sin marcar"; the rest of the quincena is still to come.
  const late = l.unmarked.filter((d) => d <= caracasDay(new Date()));
  // The last reasons used for this type, to tap instead of typing; they narrow as the admin types.
  const [reasons, setReasons] = useState<string[]>([]);
  useEffect(() => {
    if (!adding) return;
    let alive = true;
    authFetch(`/api/payroll/events?branch=${branch}&type=${adding}`)
      .then((r) => r.json())
      .then((d) => alive && d?.success && setReasons(d.notes))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [adding, branch]);
  const suggested = reasons.filter((r) => plain(r) !== plain(note.trim()) && plain(r).includes(plain(note.trim()))).slice(0, 5);
  const unpaidAbsences = l.absences.filter((a) => !(a.justified && a.paid));
  const absentPaid = l.absences.filter((a) => a.justified && a.paid);
  const partialAdjust = (l.partials ?? []).reduce((t, x) => t + x.value - l.dayValue, 0);
  const add = async () => {
    const today = caracasDay(new Date());
    const date = today < from ? from : today > to ? to : today;
    setSaving(true);
    const res = await authFetch("/api/payroll/events", { method: "POST", body: JSON.stringify({ employee_id: l.id, branch, date, type: adding, amount: Number(amount), note: note.trim() }) });
    const data = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo anotar");
    if (fromSuggestion) await authFetch("/api/payroll/events", { method: "PATCH", body: JSON.stringify({ id: fromSuggestion, reviewed: true }) }).catch(() => {});
    setFromSuggestion(null);
    setAdding(null);
    setAmount("");
    setNote("");
    onChanged();
  };
  const review = async (id: string, reviewed: boolean) => {
    const res = await authFetch("/api/payroll/events", { method: "PATCH", body: JSON.stringify({ id, reviewed }) });
    if (!res.ok) return toast.error("No se pudo marcar");
    onChanged();
  };
  const reviewedCount = l.events.filter((e) => isNoteKind(e.type) && e.reviewed_at).length;
  const remove = async (id: string) => {
    if (!confirm("¿Quitar esta anotación?")) return;
    const res = await authFetch("/api/payroll/events?id=" + id, { method: "DELETE" });
    if (!res.ok) return toast.error("No se pudo quitar");
    onChanged();
  };
  return (
    <Modal isOpen onClose={onClose} size="lg" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-2">
          <span className="pr-8 text-xl capitalize">
            {l.name} {l.joined && <JoinedChip l={l} />} {l.left && <LeftChip l={l} />}
          </span>
          <span className="flex items-center gap-2 text-sm font-normal text-soft-light">
            <Chip size="sm" variant="flat">
              {SHIFT_MAP[l.shift as Shift]?.title}
            </Chip>
            Quincena {short(from)} al {short(to)}
          </span>
        </ModalHeader>
        <ModalBody className="gap-5 pb-6">
          {/* What it is: the salary and what a day is worth, then the result in big. */}
          <div className="grid grid-cols-3 gap-2">
            {[
              ["Sueldo al mes", money(l.salary)],
              ["Valor de un día", money(l.dayValue)],
              ["Base quincena", money(l.base)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-layer-3 px-3 py-2">
                <p className="text-xs text-soft-light">{k}</p>
                <p className="font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </div>

          {/* How the net is made: one line per concept, the sign and the amount on the right. */}
          <div className="flex flex-col gap-1 rounded-2xl bg-layer-3 p-3 text-sm">
            {payRows(l).map((r, i) => (
              <NetLine key={i} label={r.label} sub={r.sub} value={i === 0 ? money(r.amount) : r.amount === 0 ? money(0) : (r.amount > 0 ? "+" : "−") + money(Math.abs(r.amount))} tone={i === 0 || r.amount === 0 ? undefined : r.amount > 0 ? "success" : "error"} />
            ))}
            <div className="mt-1 flex items-center justify-between border-t border-light/10 pt-2">
              <span className="font-medium">{toPay(l) !== l.net ? "Neto calculado" : "Neto de la quincena"}</span>
              <span className={toPay(l) !== l.net ? "tabular-nums" : "text-xl font-semibold tabular-nums"}>{money(l.net)}</span>
            </div>
            {toPay(l) !== l.net && (
              <>
                <NetLine label="Redondeo para pagar en efectivo" sub="Al $1.000 más cercano" value={(toPay(l) > l.net ? "+" : "−") + money(Math.abs(toPay(l) - l.net))} />
                <div className="flex items-center justify-between border-t border-light/10 pt-2">
                  <span className="font-medium">Total a pagar</span>
                  <span className="text-xl font-semibold tabular-nums">{money(toPay(l))}</span>
                </div>
              </>
            )}
          </div>
          <Button size="sm" variant="flat" className="self-start" startContent={<IconCopy size={16} />} onPress={() => navigator.clipboard.writeText(payText(l, from, to)).then(() => toast.success("Explicación copiada: pégala en un mensaje"), () => toast.error("No se pudo copiar"))}>
            Copiar explicación
          </Button>

          {late.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-warning/15 px-3 py-2 text-sm text-warning">
              <span>Sin marcar: {late.map(short).join(" · ")}</span>
              <button type="button" className="shrink-0 font-medium underline" onClick={() => onDay(late[0])}>
                Marcar
              </button>
            </div>
          )}

          {/* What the store administrator noted, by kind and in order of importance, to decide the pay; then the money already entered. */}
          {NOTE_ORDER.map((k) => {
            const list = l.events.filter((e) => e.type === k && (showReviewed || !e.reviewed_at));
            if (!list.length) return null;
            const { title } = NOTE_KINDS[k];
            return (
              <div key={k} className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-soft-light">
                  <Chip size="sm" variant="flat" color={KIND_COLOR[k]}>
                    {list.length}
                  </Chip>
                  {title}
                </div>
                {list.map((e, i) => (
                  <div key={i} className={"flex items-start gap-2 rounded-xl bg-layer-3 px-3 py-2 text-sm " + (e.reviewed_at ? "opacity-60" : "")}>
                    <div className="min-w-0 flex-1">
                      <p>{e.note}</p>
                      <p className="text-xs text-soft-light">
                        {short(e.date)}
                        {e.time && ` · ${e.time}`}
                        {e.reviewed_at && " · revisada"}{k === "INCIDENT" && " · sale en su recibo"}
                      </p>
                    </div>
                    {k === "BONUS_SUGGESTION" && !closed && (
                      <button
                        type="button"
                        className="text-xs text-success underline"
                        onClick={() => {
                          setAdding("BONUS");
                          setNote(e.note);
                          setFromSuggestion(e.id ?? null);
                        }}
                      >
                        dar bono
                      </button>
                    )}
                    {k === "JUSTIFICATION_SUGGESTION" && (
                      <button type="button" className="text-xs text-warning underline" onClick={() => onDay(e.date)}>
                        revisar el día
                      </button>
                    )}
                    {!closed && e.id && (
                      <button type="button" className="text-xs text-soft-light underline" onClick={() => review(e.id!, !e.reviewed_at)}>
                        {e.reviewed_at ? "deshacer" : "revisada"}
                      </button>
                    )}
                    {!closed && e.id && (
                      <button type="button" className="text-xs text-soft-light underline" onClick={() => remove(e.id!)}>
                        quitar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
          {reviewedCount > 0 && (
            <button type="button" className="self-start text-xs text-soft-light underline" onClick={() => setShowReviewed((v) => !v)}>
              {showReviewed ? "Ocultar las revisadas" : `Ver revisadas (${reviewedCount})`}
            </button>
          )}
          {l.events.some((e) => e.type === "BONUS" || e.type === "DEDUCTION" || e.type === "ADVANCE") && (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium uppercase tracking-wide text-soft-light">Bonos, descuentos y adelantos</p>
              {l.events
                .filter((e) => e.type === "BONUS" || e.type === "DEDUCTION" || e.type === "ADVANCE")
                .map((e, i) => (
                  <div key={i} className="flex items-start gap-2 rounded-xl bg-layer-3 px-3 py-2 text-sm">
                    <Chip size="sm" variant="flat" color={e.type === "BONUS" ? "success" : e.type === "ADVANCE" ? "warning" : "danger"}>
                      {TYPE[e.type]}
                    </Chip>
                    <div className="min-w-0 flex-1">
                      <p>{e.note}</p>
                      <p className="text-xs text-soft-light">{short(e.date)}</p>
                    </div>
                    <span className={"tabular-nums " + (e.type === "BONUS" ? "text-success" : "text-error")}>{(e.type === "BONUS" ? "+" : "−") + money(e.amount)}</span>
                    {!closed && e.id && (
                      <button type="button" className="text-xs text-soft-light underline" onClick={() => remove(e.id!)}>
                        quitar
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}

          {!closed && !adding && (
            <div className="flex gap-2">
              <Button color="success" variant="flat" onPress={() => { setFromSuggestion(null); setAdding("BONUS"); }}>
                + Bono
              </Button>
              <Button color="danger" variant="flat" onPress={() => { setFromSuggestion(null); setAdding("DEDUCTION"); }}>
                − Descuento
              </Button>
              <Button color="warning" variant="flat" onPress={() => { setFromSuggestion(null); setAdding("ADVANCE"); }}>
                Adelanto
              </Button>
            </div>
          )}
          {adding && (
            <div className="flex flex-col gap-3 rounded-2xl bg-layer-3 p-4">
              <p className="text-sm font-medium">{adding === "BONUS" ? "Bono" : adding === "ADVANCE" ? "Adelanto ya entregado" : "Descuento"}</p>
              <MoneyInput size="sm" label="Monto en pesos" value={amount} onValueChange={setAmount} />
              <Input size="sm" label="Motivo" value={note} onValueChange={setNote} maxLength={300} />
              {suggested.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {suggested.map((r) => (
                    <Chip key={r} size="sm" variant="flat" className="cursor-pointer" onClick={() => setNote(r)}>
                      {r}
                    </Chip>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Button color="primary" isLoading={saving} isDisabled={!Number(amount) || !note.trim()} onPress={add}>
                  Anotar
                </Button>
                <Button variant="light" onPress={() => { setFromSuggestion(null); setAdding(null); }}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

export default function QuincenaPage() {
  const branch = useParams().branch as BusinessBranch;
  const today = caracasDay(new Date());
  // The first quincena that exists in the system is the one the payroll started with; earlier ones cannot be chosen.
  const todayHalf: 1 | 2 = Number(today.slice(8)) <= 15 ? 1 : 2;
  const startsToday = hasData(Number(today.slice(0, 4)), Number(today.slice(5, 7)), todayHalf);
  // A link from Hoy (?open=<employee>_<date>) lands on the quincena of that day, with its window open.
  const asked = useSearchParams().get("open")?.match(/^(\w+)_(\d{4}-\d{2}-\d{2})$/) ?? null;
  const [month, setMonth] = useState(asked ? asked[2].slice(0, 7) : startsToday ? today.slice(0, 7) : FIRST_MONTH);
  const [half, setHalf] = useState<1 | 2>(asked ? (Number(asked[2].slice(8)) <= 15 ? 1 : 2) : startsToday ? todayHalf : FIRST_QUINCENA.half);
  const [data, setData] = useState<Answer | null>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const [onlyNotes, setOnlyNotes] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  // The day of a person opened from the calendar (same window the store administrator uses), also from a link in Hoy: ?open=<employee>_<date>.
  const [openDay, setOpenDay] = useState<{ id: string; date: string } | null>(asked ? { id: asked[1], date: asked[2] } : null);
  const [collapsed, setCollapsed] = useState<Shift[]>([]);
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

  // Previous / next quincena: two per month, so it is a count of half-months.
  const atFirst = quincenaIndex(Number(month.slice(0, 4)), Number(month.slice(5)), half) <= quincenaIndex(FIRST_QUINCENA.year, FIRST_QUINCENA.month, FIRST_QUINCENA.half);
  const go = (delta: number) => {
    const i = quincenaIndex(Number(month.slice(0, 4)), Number(month.slice(5)), half) + delta;
    if (i < quincenaIndex(FIRST_QUINCENA.year, FIRST_QUINCENA.month, FIRST_QUINCENA.half) || i > nowIndex) return;
    setMonth(`${Math.floor(i / 24)}-${String(Math.floor((i % 24) / 2) + 1).padStart(2, "0")}`);
    setHalf((((i % 24) % 2) + 1) as 1 | 2);
  };
  // The months of the picker, newest first: from the current one down to the first one of the system. There is nothing to show in the future.
  const nowIndex = quincenaIndex(Number(today.slice(0, 4)), Number(today.slice(5, 7)), todayHalf);
  const atLast = quincenaIndex(Number(month.slice(0, 4)), Number(month.slice(5)), half) >= nowIndex;
  const months = useMemo(() => {
    const keys: string[] = [];
    for (let k = 0; k < 120; k++) {
      const d = new Date(Date.UTC(FIRST_QUINCENA.year, FIRST_QUINCENA.month - 1 + k, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      if (key > today.slice(0, 7)) break;
      keys.push(key);
    }
    return (keys.includes(month) ? keys : [...keys, month].sort()).reverse();
  }, [today, month]);

  const act = async (method: "POST" | "DELETE") => {
    if (!confirm(method === "POST" ? "¿Cerrar la quincena? Los montos quedan guardados como están." : "¿Reabrir la quincena para corregirla?")) return;
    setBusy(true);
    const res = await authFetch("/api/payroll/quincena?" + qs, { method });
    const d = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(d?.message ?? "No se pudo");
    load();
  };

  const days = quincenaDates(Number(month.slice(0, 4)), Number(month.slice(5)), half);
  const lines = data?.closed?.lines ?? data?.lines ?? [];
  const total = sum(lines, (l) => (l.left ? 0 : toPay(l)));
  // "Por marcar" = days that already happened (today included) and nobody marked. Days still to come are not pending, they only keep the quincena from closing.
  const lateOf = (l: Line) => l.unmarked.filter((d) => d <= today);
  const pending = sum(lines, (l) => lateOf(l).length);
  const pendingPeople = lines.filter((l) => lateOf(l).length > 0).length;
  const notesTotal = sum(lines, (l) => notesOf(l).n);
  const notesPeople = lines.filter((l) => notesOf(l).n > 0).length;
  const toCome = sum(lines, (l) => l.unmarked.length) - pending;
  // Days someone came and nobody registered their exit: they are fixed from the day's window before the quincena can close.
  const openDays = lines.flatMap((l) => (l.open ?? []).map((date) => ({ id: l.id, name: l.name.split(" ")[0], date })));
  const blockers = (pending > 0 ? 1 : 0) + openDays.length;
  const last = days[days.length - 1];
  const q = plain(search.trim());
  const shown = lines.filter((l) => (!q || plain(l.name).includes(q)) && (!onlyPending || lateOf(l).length > 0) && (!onlyNotes || notesOf(l).n > 0));
  const picked = lines.find((l) => l.id === pickedId) ?? null;
  const columns = days.length + 6;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 rounded-3xl bg-layer-2 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button isIconOnly size="md" variant="light" aria-label="Volver" onPress={() => router.back()}>
          <IconArrowNarrowLeft size={22} />
        </Button>
        <Button isIconOnly size="md" variant="flat" aria-label="Quincena anterior" isDisabled={atFirst} onPress={() => go(-1)}>
          <IconChevronLeft size={20} />
        </Button>
        <Select aria-label="Mes" size="sm" className="w-48" selectedKeys={[month]} disallowEmptySelection onSelectionChange={(k) => {
            const next = [...k][0] as string;
            setMonth(next);
            if (next === FIRST_MONTH && half < FIRST_QUINCENA.half) setHalf(FIRST_QUINCENA.half);
            if (next === today.slice(0, 7) && half > todayHalf) setHalf(todayHalf);
          }}>
          {months.map((m) => (
            <SelectItem key={m}>{monthLabel(m)}</SelectItem>
          ))}
        </Select>
        <Button isIconOnly size="md" variant="flat" aria-label="Quincena siguiente" isDisabled={atLast} onPress={() => go(1)}>
          <IconChevronRight size={20} />
        </Button>
        <Tabs aria-label="Quincena" size="sm" selectedKey={String(half)} disabledKeys={[...(month === FIRST_MONTH && FIRST_QUINCENA.half === 2 ? ["1"] : []), ...(month === today.slice(0, 7) && todayHalf === 1 ? ["2"] : [])]} onSelectionChange={(k) => setHalf(Number(k) as 1 | 2)}>
          <Tab key="1" title="Del 1 al 15" />
          <Tab key="2" title="Del 16 al fin de mes" />
        </Tabs>
        <Input
          aria-label="Buscar empleado"
          placeholder="Buscar empleado…"
          size="sm"
          className="min-w-52 flex-1"
          isClearable
          value={search}
          onValueChange={setSearch}
          onClear={() => setSearch("")}
          startContent={<IconSearch size={18} className="text-soft-light" />}
        />
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-soft-light">
        <span className="flex items-center gap-1"><IconCheck size={14} className="text-success" /> Vino</span>
        <span className="flex items-center gap-1"><IconClockHour4 size={14} className="text-primary" /> Otro turno (M mañana · T tarde · C completo)</span>
        <span className="flex items-center gap-1"><IconX size={14} className="text-danger" /> Falta</span>
        <span className="flex items-center gap-1"><IconFileCheck size={14} className="text-warning" /> Falta justificada</span>
        <span className="flex items-center gap-1"><IconMoon size={14} /> Descanso</span>
        <span className="flex items-center gap-1"><span className="h-3.5 w-3.5 rounded bg-warning/30" /> Sin marcar</span>
        <span className="flex items-center gap-1"><span className="h-3.5 w-3.5 rounded bg-light/10" /> Fuera del contrato</span>
      </p>

      {data && lines.length > 0 && !data.closed && (
        <div className={"flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3 py-1.5 text-sm " + (blockers === 0 ? "bg-success/10" : "bg-layer-3")}>
          <span className={"font-semibold " + (blockers === 0 ? "text-success" : "")}>
            {blockers === 0 ? (toCome > 0 ? `Todo al día · se cierra el ${short(last)}` : "Lista para cerrar") : `Falta resolver ${blockers}`}
          </span>
          {pending > 0 &&
            (pendingPeople === lines.length ? (
              <Chip size="sm" color="warning" variant="flat">
                {plural(pending, "día por marcar", "días por marcar")} · {plural(pendingPeople, "persona", "personas")}
              </Chip>
            ) : (
              // A toggle: pressed = the table shows only those people.
              <button type="button" onClick={() => setOnlyPending((v) => !v)} aria-pressed={onlyPending}>
                <Chip size="sm" color="warning" variant={onlyPending ? "solid" : "flat"}>
                  {plural(pending, "día por marcar", "días por marcar")} · {plural(pendingPeople, "persona", "personas")}
                </Chip>
              </button>
            ))}
          {openDays.map((x) => (
            <button key={x.id + x.date} type="button" onClick={() => setOpenDay({ id: x.id, date: x.date })} title="Abrir el día para cerrar el turno">
              <Chip size="sm" color="danger" variant="flat">
                {x.name} sin salida el {short(x.date)} · cerrar turno
              </Chip>
            </button>
          ))}
          {toCome > 0 && pending + openDays.length > 0 && (
            <Chip size="sm" variant="flat">
              {plural(toCome, "día por llegar", "días por llegar")}
            </Chip>
          )}
          {notesTotal > 0 && (
            <button type="button" onClick={() => setOnlyNotes((v) => !v)} aria-pressed={onlyNotes} title="Anotaciones de la administradora de tienda (no impiden cerrar)">
              <Chip size="sm" color="primary" variant={onlyNotes ? "solid" : "flat"}>
                {plural(notesTotal, "anotación", "anotaciones")} · {plural(notesPeople, "persona", "personas")}
              </Chip>
            </button>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto rounded-2xl bg-layer-3">
        {data === null && <p className="p-4 text-sm text-soft-light">Cargando…</p>}
        {data && lines.length > 0 && (
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-xs text-soft-light">
                <th className="sticky left-0 top-0 z-30 h-9 min-w-56 bg-layer-3 px-3 text-left font-normal">Empleado</th>
                {days.map((d) => (
                  <th key={d} className={"sticky top-0 z-20 h-9 w-8 min-w-8 bg-layer-3 px-0 text-center font-normal " + (d === today ? "text-primary" : "")}>
                    {Number(d.slice(8))}
                  </th>
                ))}
                {["Base", "Ajustes", "Bonos", "Descuentos", "Neto quincena"].map((h) => (
                  <th key={h} className="sticky top-0 z-20 h-9 min-w-24 bg-layer-3 px-3 text-right font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {SHIFT_ORDER.map((sh) => {
                const group = shown.filter((l) => l.shift === sh).sort((a, b) => Number(!!a.left) - Number(!!b.left));
                if (!group.length) return null;
                return (
                  <FragmentGroup key={sh} shift={sh} layer={SHIFT_ORDER.indexOf(sh)} group={group} columns={columns} open={!collapsed.includes(sh)} onToggle={() => setCollapsed((c) => (c.includes(sh) ? c.filter((x) => x !== sh) : [...c, sh]))}>
                    {group.map((l, k) => {
                      const o = !collapsed.includes(sh);
                      return (
                        <tr key={l.id} tabIndex={o ? 0 : -1} aria-hidden={!o} className={"group cursor-pointer outline-none " + (l.left ? "opacity-50 " : "") + (o ? "[&>td]:border-b [&>td]:border-light/5" : "pointer-events-none")} onClick={() => setPickedId(l.id)} onKeyDown={(e) => e.key === "Enter" && setPickedId(l.id)}>
                          <td className={"sticky left-0 z-10 truncate border-l-8 border-l-layer-3 bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 pl-4 pr-3 font-medium capitalize " + (k === 0 ? "rounded-tl-3xl" : "")}>
                            <Slot open={o}>
                              <IconCornerDownRight size={16} className="mr-2 inline text-soft-light" />
                              {l.name}
                              {l.joined && <JoinedChip l={l} />}
                              {l.left && <LeftChip l={l} />}
                              {notesOf(l).top && (
                                <Chip size="sm" variant="flat" color={KIND_COLOR[notesOf(l).top!]} className="ml-2 align-middle" title={NOTE_KINDS[notesOf(l).top!].title}>
                                  {notesOf(l).n}
                                </Chip>
                              )}
                            </Slot>
                          </td>
                          {days.map((d) => (
                            <td key={d} className={"bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-0 text-center"}>
                              <Slot open={o}>
                                <button type="button" className="relative mx-auto flex size-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors hover:bg-light/15 focus-visible:bg-light/15 focus-visible:ring-2 focus-visible:ring-brand-primary active:bg-light/25" aria-label={`Abrir el día ${short(d)} de ${l.name}`} onClick={(ev) => { ev.stopPropagation(); setOpenDay({ id: l.id, date: d }); }}>
                                  <Cell l={l} date={d} today={today} />
                                  {l.open?.includes(d) && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-danger" title="Sin salida registrada" />}
                                </button>
                              </Slot>
                            </td>
                          ))}
                          <td className="bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-3 text-right tabular-nums text-soft-light">
                            <Slot open={o}>{money(l.base)}</Slot>
                          </td>
                          <td className={"bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-3 text-right tabular-nums " + (adjust(l) < 0 ? "text-error" : adjust(l) > 0 ? "text-success" : "text-soft-light")}>
                            <Slot open={o}>{adjust(l) ? (adjust(l) > 0 ? "+" : "−") + money(Math.abs(adjust(l))) : "—"}</Slot>
                          </td>
                          <td className="bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-3 text-right tabular-nums text-success">
                            <Slot open={o}>{l.bonuses ? "+" + money(l.bonuses) : "—"}</Slot>
                          </td>
                          <td className="bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-3 text-right tabular-nums text-error">
                            <Slot open={o}>{l.deductions ? "−" + money(l.deductions) : "—"}</Slot>
                          </td>
                          <td className={"border-r-8 border-r-layer-3 bg-layer-2 group-hover:bg-layer-3 group-focus-visible:bg-layer-3 px-3 text-right font-semibold tabular-nums " + (k === 0 ? "rounded-tr-3xl" : "")}>
                            <Slot open={o}>{money(toPay(l))}</Slot>
                          </td>
                        </tr>
                      );
                    })}
                  </FragmentGroup>
                );
              })}
          </table>
        )}
        {data && lines.length > 0 && !shown.length && <p className="p-4 text-sm text-soft-light">Nadie coincide con la búsqueda.</p>}
        {data?.noData && <p className="p-4 text-sm text-soft-light">Sin datos: el sistema empezó a usarse desde el 16 de diciembre de 2026.</p>}
        {data && !data.noData && !lines.length && <p className="p-4 text-sm text-soft-light">No hay empleados activos con sueldo en esta tienda.</p>}
      </div>
      {!!data?.noSalary.length && <p className="text-sm text-warning">Sin sueldo (no entran): {data.noSalary.join(", ")}. Ponles el sueldo en Sueldos.</p>}

      {data && lines.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-layer-3 px-4 py-2">
          <span className="text-sm text-soft-light">{!data.closed && pending + toCome > 0 ? "Total proyectado" : "Total"} · {plural(lines.length, "persona", "personas")}</span>
          <span className="text-xl font-semibold tabular-nums">{money(total)}</span>
          {data.closed ? (
            <Chip size="sm" color="success" variant="flat">
              Cerrada el {dayLabel(caracasDay(new Date(data.closed.at)), true)}
            </Chip>
          ) : null}
          <div className="ml-auto">
            {data.closed ? (
              <div className="flex gap-2">
                <Button as={Link} href={`/${branch}/dashboard/nomina/recibos?year=${month.slice(0, 4)}&month=${Number(month.slice(5))}&half=${half}`} size="sm" color="primary" startContent={<IconPrinter size={16} />}>
                  Recibos
                </Button>
                <Button size="sm" variant="flat" isLoading={busy} onPress={() => act("DELETE")}>
                  Reabrir para corregir
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button as={Link} href={`/${branch}/dashboard/nomina/recibos?year=${month.slice(0, 4)}&month=${Number(month.slice(5))}&half=${half}&vivo=1`} size="sm" variant="flat" startContent={<IconPrinter size={16} />}>
                  Recibos de hoy
                </Button>
                <Button size="sm" color="primary" isLoading={busy} isDisabled={pending + toCome + openDays.length > 0} onPress={() => act("POST")}>
                  Cerrar quincena
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {picked && <Detail key={picked.id} l={picked} branch={branch} from={days[0]} to={days[days.length - 1]} closed={!!data?.closed} onClose={() => setPickedId(null)} onChanged={load} onDay={(date) => { setPickedId(null); setOpenDay({ id: picked.id, date }); }} />}
      <DayModal target={openDay} readOnly={!!data?.closed} preload={openDay?.date ?? ""} branch={branch} onClose={() => setOpenDay(null)} onSaved={load} />
    </div>
  );
}

/** A cell's content that slides shut (height and fade) when its shift folds: table rows cannot animate their own height, so the content does it. */
function Slot({ open, children }: { open: boolean; children: React.ReactNode }) {
  return <div className={"overflow-hidden transition-all duration-300 ease-out " + (open ? "max-h-14 py-2 opacity-100" : "max-h-0 py-0 opacity-0")}>{children}</div>;
}

// One soft tint per shift (never green, red or yellow: those already mean came, absent and unmarked). A tint is a gradient over the opaque row color so the sticky name column still hides what scrolls under it.
const TONE = SHIFT_TONE;

/** A shift as an accordion: its own row (name, count and, when closed, its totals) and, opened, its people sunk in an indented block of another color with the subtotal closing it. */
const JoinedChip = ({ l }: { l: Line }) => (
  <Chip size="sm" variant="flat" color="primary" className="ml-2 align-middle" title="Entró durante esta quincena: los días anteriores no cuentan">
    <span className="normal-case">Ingresó el {l.start?.slice(8)}/{l.start?.slice(5, 7)}</span>
  </Chip>
);

const LeftChip = ({ l }: { l: Line }) => (
  <Chip size="sm" variant="flat" color="default" className="ml-2 align-middle" title="Ya se le pagó al salir: no se paga otra vez en la quincena">
    <span className="normal-case">Ya no está · salió el {l.end?.slice(8)}/{l.end?.slice(5, 7)}</span>
  </Chip>
);

function FragmentGroup({ shift, layer, group, columns, open, onToggle, children }: { shift: Shift; layer: number; group: Line[]; columns: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const days = columns - 6;
  const { tint, pill } = TONE[shift];
  const title = "Turno " + SHIFT_MAP[shift].title.toLowerCase();
  const payable = group.filter((l) => !l.left);
  const totals = [sum(payable, (l) => l.base), sum(payable, adjust), sum(payable, (l) => l.bonuses), sum(payable, (l) => l.deductions), sum(payable, toPay)];
  const sunk = "bg-layer-2 " + tint;
  return (
    <tbody>
      <tr className="group cursor-pointer text-sm" onClick={onToggle} aria-expanded={open}>
        <td className="sticky left-0 top-9 bg-layer-3 px-3 py-3 group-hover:bg-layer-2" style={{ zIndex: 13 + layer * 2 }}>
          <span className="flex items-center gap-2">
            <IconChevronDown size={18} className={"text-soft-light transition " + (open ? "" : "-rotate-90")} />
            <span className={"rounded-full px-2.5 py-1 text-xs font-medium " + pill}>{title}</span>
            <span className="text-xs text-soft-light">{plural(group.length, "persona", "personas")}</span>
          </span>
        </td>
        <td colSpan={days} className="sticky top-9 bg-layer-3 group-hover:bg-layer-2" style={{ zIndex: 12 + layer * 2 }} />
        {totals.map((t, i) => (
          <td key={i} className={"sticky top-9 bg-layer-3 px-3 py-3 group-hover:bg-layer-2 text-right tabular-nums " + (i === 4 ? "font-semibold" : "text-soft-light")} style={{ zIndex: 12 + layer * 2 }}>
            {!open && (i === 1 ? (t ? money(t) : "—") : money(t))}
          </td>
        ))}
      </tr>
      {children}
      <tr className={"text-xs font-medium " + (open ? "" : "pointer-events-none")} aria-hidden={!open}>
        <td className={"sticky left-0 z-10 rounded-bl-3xl border-l-8 border-l-layer-3 pl-4 pr-3 " + sunk}>
          <Slot open={open}>Subtotal {title.toLowerCase()}</Slot>
        </td>
        <td colSpan={days} className={sunk} />
        {totals.map((t, i) => (
          <td key={i} className={"px-3 text-right tabular-nums " + sunk + (i === 4 ? " rounded-br-3xl border-r-8 border-r-layer-3" : " text-soft-light")}>
            <Slot open={open}>{money(t)}</Slot>
          </td>
        ))}
      </tr>
      <tr aria-hidden>
        <td colSpan={columns} className="h-2" />
      </tr>
    </tbody>
  );
}
