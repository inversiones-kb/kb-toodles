"use client";

import { auth } from "@/firebaseConfig";
import { useAuthStore } from "@/app/context/AuthProvider";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { authFetch } from "@/lib/auth-fetch";
import { FingerEnroll } from "@/components/attendance/FingerEnroll";
import { feel } from "@/lib/haptic";
import { FingerPad, useFingerLoop } from "@/components/attendance/FingerPad";
import { NumberPad } from "@/components/attendance/NumberPad";
import { enrollEnd, type EnrollResult } from "@/utils/finger-enroll";
import type { FingerState } from "@/utils/finger-flow";
import { SHIFT_MAP, SHIFT_OPTIONS, type Shift } from "@/types/employee.types";
import { Button, Chip, Input } from "@heroui/react";
import { AnimatePresence, motion } from "framer-motion";
import { useParams, useRouter } from "next/navigation";
import { IconAlertTriangle, IconCash, IconCheck, IconLogin2, IconLogout, IconReceipt2 } from "@tabler/icons-react";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { hoursMinutes, SHIFT_HOURS, to12h } from "@/utils/payroll";
import { useCallback, useEffect, useRef, useState } from "react";

// The store's attendance post: one defined computer. They identify with their ID number (a fingerprint reader will replace this), mark
// their arrival with the money they came with, note their own expenses, and confirm their exit with the money they leave with.
// The admin authorizes the computer once, from Nómina; without that key nothing here works.

type Day = { arrival: string; late_min: number; cash_in: number; expenses: { amount: number; concept: string }[]; leave: string | null; cash_out: number | null; request: { kind: "END" | "LUNCH_OUT" | "LUNCH_BACK"; at: string } | null; lunch: boolean; breaks: number };
type Person = { id?: string; name: string; label?: string; finger?: boolean; pending: boolean; shift: Shift; doc_number?: number };
type Answer = {
  success: boolean;
  message?: string;
  unknown?: boolean;
  employee?: Person;
  employee_id?: string;
  day?: Day | null;
  templates?: { id: string; templates: string[] }[];
};

// Time in the store (Caracas): the post shows it so nobody doubts the hour.
const useNow = (ms: number) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
};
const CARACAS = "America/Caracas";

// The shift that is on right now, to preselect it for someone who registers: morning until 12:30 (the system's own cut), afternoon after.
const currentShift = (d: Date): Shift => {
  const [h, m] = d.toLocaleTimeString("en-GB", { timeZone: CARACAS, hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  return h * 60 + m < 12 * 60 + 30 ? "MORNING" : "AFTERNOON";
};

// Names: capital letter on each word, no spell-checker turning a surname into another word.
const nameField = { autoCapitalize: "words", autoCorrect: "off", spellCheck: "false", autoComplete: "off" } as const;

const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

export default function AttendancePost() {
  const router = useRouter();
  // The store is known by the computer's key or, on a register's computer, by the cashier who is signed in.
  const [access, setAccess] = useState<{ key: string | null; session: boolean } | null>(null);
  const [doc, setDoc] = useState("");
  const [step, setStep] = useState<"id" | "enroll" | "register" | "menu" | "arrive" | "leave" | "done">("id");
  const [person, setPerson] = useState<Person | null>(null);
  const [day, setDay] = useState<Day | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = useAuthStore((s) => s.user?.role === "ADMIN");
  // The store comes from the address, like the login screen: /la-fria/asistencia. The address alone opens nothing: the server checks it
  // against the computer's key or the signed-in user.
  const param = useParams().branch as string;
  const branch = param as BusinessBranch;
  const now = useNow(20_000);
  // The ID number is the fallback: hidden while the finger works, open when the finger cannot be used.
  const [showDoc, setShowDoc] = useState(false);
  const [padState, setPadState] = useState<FingerState>("starting");
  // No finger to use: no reader, no connection, or nobody enrolled yet (then the ID number is the way in, and enrolling is exactly what comes next).
  const fingerOff = padState === "no-reader" || padState === "offline" || padState === "no-prints";
  // A finger that was just tried is newer news than the notice: the pad's own answer ("no te reconocí") takes its place.
  useEffect(() => {
    if (padState === "nomatch") setMessage(null);
  }, [padState]);
  // A notice on the pad fades on its own: nobody is there to dismiss it.
  useEffect(() => {
    if (step !== "id" || !message) return;
    const t = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(t);
  }, [step, message]);
  // The ID form opens only when asked for, when the finger cannot be used, or while something is typed: a notice on the pad (e.g. "no te reconocí") must not open it.
  const docOpen = showDoc || fingerOff || !!doc;
  const readerWorks = padState === "waiting" || padState === "nomatch" || padState === "no-prints";
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [concept, setConcept] = useState("");
  const [registering, setRegistering] = useState(false);
  const lastRef = useRef<HTMLInputElement>(null);
  const [reg, setReg] = useState({ name: "", last_name: "" });
  const [shift, setShift] = useState<Shift>("MORNING");
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The finger is the way in (FingerPad) and the ID number the fallback.
  const [method, setMethod] = useState<"huella" | "cedula">("cedula");

  useEffect(() => {
    auth.authStateReady().then(() => setAccess({ key: localStorage.getItem("kiosk_key"), session: !!auth.currentUser }));
  }, []);

  const reset = useCallback(() => {
    setStep("id");
    setRegistering(false);
    setDoc("");
    setPerson(null);
    setDay(null);
    setAmount("");
    setConcept("");
    setMessage(null);
    setNotice(null);
    setReg({ name: "", last_name: "" });
    setMethod("cedula");
    setShowDoc(false);
  }, []);
  // After a result or ten seconds without touching anything, back to the start so the next person never sees someone else's data.
  useEffect(() => {
    if (idle.current) clearTimeout(idle.current);
    // On a register's computer (a cashier is signed in) the post hands the screen back to the register when it is done or left alone.
    const toRegister = () => router.replace("/");
    if (step === "id") {
      if (access?.session && !isAdmin) idle.current = setTimeout(toRegister, 45_000);
    } else idle.current = setTimeout(step === "done" && access?.session && !isAdmin ? toRegister : reset, step === "done" ? 8_000 : step === "enroll" ? 180_000 : 10_000);
    return () => {
      if (idle.current) clearTimeout(idle.current);
    };
  }, [step, amount, concept, reg, doc, reset, access, router, isAdmin]);

  const post = async (payload: object): Promise<Answer> => {
    const init = { method: "POST", headers: { "content-type": "application/json", ...(access?.key ? { "x-kiosk-key": access.key } : {}), "x-branch": branch }, body: JSON.stringify(payload) };
    const res = await (access?.session ? authFetch("/api/kiosk", init) : fetch("/api/kiosk", init)).catch(() => null);
    return (await res?.json().catch(() => null)) ?? { success: false, message: "Sin conexión. Intenta otra vez." };
  };
  const send = async (payload: object): Promise<Answer> => {
    setBusy(true);
    const data = await post(payload);
    setBusy(false);
    return data;
  };
  const took = (a: Answer) => {
    if (a.employee) setPerson(a.employee);
    if (a.day !== undefined) setDay(a.day);
    setMessage(a.message ?? null);
  };

  // Registering is not saved yet: the data waits on screen, the finger is taken, and only then the server creates the person and the fingerprint together.
  const startRegister = () => {
    if (!readerWorks) return setMessage("El lector no está listo. Avisa a la administradora.");
    setMessage(null);
    setRegistering(true);
    setPerson({ name: reg.name.trim().split(" ")[0], label: `${reg.name} ${reg.last_name}`.trim(), finger: false, pending: false, shift });
    setStep("enroll");
  };

  const identify = async () => {
    setRegistering(false);
    const a = await send({ action: "lookup", doc_number: doc });
    if (a.unknown) {
      setMessage(null);
      setShift(currentShift(new Date()));
      return setStep("register");
    }
    // The ID number alone is only the way in while the finger cannot be used: a person who already has their fingerprint uses it.
    if (a.success && a.employee?.finger === true && readerWorks) {
      setDoc("");
      return setMessage("Ya tienes tu huella registrada. Ponla en el lector.");
    }
    took(a);
    // Nobody here has a fingerprint yet: it is taken right now, unless the finger cannot be used (then the ID number does as before).
    if (a.success) setStep(a.employee?.finger === false && readerWorks ? "enroll" : "menu");
  };

  const saveFinger = async (templates: string[]) => {
    // One retry when no answer came back (a lost answer must not lose the registration for nothing); if the first try did save, the second says the ID is
    // already registered and the person is looked up as usual.
    const body = registering ? { action: "register", doc_number: doc, ...reg, shift, templates } : { action: "enroll", doc_number: doc, templates };
    let a = await post(body);
    if (!a.success && !a.employee) a = await post(body);
    const saved = a.success || (!registering && a.employee?.finger === true);
    if (saved && a.employee) {
      setPerson(a.employee);
      if (a.employee_id) cached.current = [...(cached.current ?? []), { id: a.employee_id, templates }];
    }
    return saved;
  };
  const onEnrolled = (r: EnrollResult) => {
    if (r === "saved") {
      setMethod("huella");
      return setStep("menu");
    }
    // Right after registering, "No soy yo" goes back to the form with what was typed, to correct it.
    if (r === "cancelled" && registering) return setStep("register");
    if (r === "cancelled" || r === "duplicate") {
      reset();
      if (r === "duplicate") setMessage(enrollEnd.duplicate);
      return;
    }
    if (registering) {
      // Nothing was saved: the administrator registers them by hand.
      reset();
      return setMessage("No quedó registrado. Pide ayuda a la administradora.");
    }
    setStep("menu"); // the finger did not work out: the ID number carries on as before
  };

  // The expense is written on the menu itself: on success the list above updates and the fields clear.
  const addExpense = async () => {
    const a = await send({ action: "expense", doc_number: doc, amount: n, concept: concept.trim() });
    took(a);
    if (!a.success) return setNotice(null);
    setMessage(null);
    setNotice("Gasto anotado");
    setAmount("");
    setConcept("");
  };

  const act = async (payload: object) => {
    const a = await send({ ...payload, doc_number: doc, method });
    took(a);
    if (a.success) setStep("done");
  };


  // The store's templates: downloaded once when the post opens (the loop retries while it fails) and updated here when someone enrolls.
  // One device per store, so nothing else changes them; reloading the page reads them again.
  const cached = useRef<{ id: string; templates: string[] }[] | null>(null);
  const loadTemplates = async () => {
    if (!cached.current) {
      const a = await post({ action: "templates" });
      if (a.success) cached.current = a.templates ?? [];
    }
    return cached.current;
  };
  // The reader named someone: the server says if they are of this store and still working.
  const onFinger = async (id: string) => {
    const a = await post({ action: "identify", employee_id: id });
    if (!(a.success && a.employee?.doc_number)) return false;
    setMethod("huella");
    setDoc(String(a.employee.doc_number));
    took(a);
    setStep("menu");
    return true;
  };

  // While someone's own screen is open the reader keeps listening: the same finger is nothing new; another person's finger takes the screen to
  // that person (never two people's data mixed); a finger that is nobody's leaves to the start, where the pad says so.
  const hub = step === "menu" || step === "arrive" || step === "leave";
  useFingerLoop({
    active: hub,
    restartOn: person?.id,
    loadTemplates,
    onFound: async (id) => {
      if (id === person?.id) return "ignore";
      setAmount("");
      setConcept("");
      const taken = await onFinger(id);
      if (taken) feel("ok");
      return taken;
    },
    onState: (s) => {
      if (s !== "nomatch") return;
      feel("warn");
      reset();
      setMessage("No te reconocí. Intenta otra vez.");
    },
  });

  if (!access) return null;
  // A computer authorized for one store that opens the other one's address goes to its own.
  const keyBranch = access.key?.split(":")[0];
  if (access.key && !access.session && keyBranch !== branch && BUSINESS_BRANCHES.includes(keyBranch as BusinessBranch)) {
    router.replace(`/${keyBranch}/asistencia`);
    return null;
  }
  if (!access.key && !access.session)
    return (
      <main className="dark flex min-h-dvh items-center justify-center bg-background p-6 text-center text-light">
        <p className="max-w-md text-lg">Este computador no está autorizado como puesto de jornada. Entra con la sesión de caja, o pide que lo autoricen como puesto.</p>
      </main>
    );

  const n = Number(amount);
  // A fixed tablet used with a raised index finger: big targets, big text.
  const big = "h-20 text-xl xs:h-24 xs:text-2xl";

  return (
    <div className="dark min-h-dvh bg-background text-light">
      {/* The width of each card lives on the card itself (not on main): the one that leaves keeps its own while it fades, so nothing resizes between two screens.
          The screen scrolls inside main (touch only, no bar) and never the page: the slide of a transition must not make a scrollbar flash. */}
      <main className={"h-dvh overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden " + (step === "id" || step === "enroll" ? "overflow-y-hidden" : "overflow-y-auto")}>
        {/* Each screen fades and slides in as the previous one leaves, so a change of step is felt and not a jump. */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            // Another person's finger on someone's own screen is a new card too: the first fades out with their data, the next one in.
            key={hub ? `${step}:${person?.id ?? ""}` : step}
            className={step === "id" ? "h-dvh" : step === "enroll" ? "flex h-dvh items-center justify-center p-4 xs:p-6" : "mx-auto flex min-h-dvh w-full flex-col justify-center gap-4 p-4 xs:gap-5 xs:p-6 " + (step === "menu" && day ? "max-w-4xl" : "max-w-xl")}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
        {step === "id" && (
          <div className="relative flex h-dvh flex-col overflow-hidden px-4 py-4 xs:px-8 xs:py-6">
            {/* A soft vignette: the corners go darker so the eye stays in the middle. */}
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(0,0,0,0.45)_100%)]" />
            {/* The store's own device has no way out: the way back exists only for someone who came in with a session. */}
            {access.session && !access.key && (
              <Button className="self-start" variant="light" onPress={() => router.replace("/")}>
                {isAdmin ? "← Volver" : "← Volver a la caja"}
              </Button>
            )}
            {/* Least important: where we are and what time it is, small and gray at the edge. */}
            <header className="flex items-center justify-between text-soft-light">
              <span className="rounded-full bg-layer-2 px-4 py-1 text-base font-medium">{BUSINESS_BRANCH_MAP[branch]?.title}</span>
              <div className="text-right">
                <p className="text-2xl font-medium tabular-nums">{now.toLocaleTimeString("es-VE", { timeZone: CARACAS, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, " ")}</p>
                <p className="text-sm first-letter:uppercase">{now.toLocaleDateString("es-VE", { timeZone: CARACAS, weekday: "long", day: "numeric", month: "long" })}</p>
              </div>
            </header>
            {/* The one thing to do: the finger. Everything else is smaller and quieter. */}
            <section className="flex flex-1 flex-col items-center justify-center gap-4 xs:gap-6">
              <FingerPad active={step === "id"} compact={docOpen} loadTemplates={loadTemplates} onFound={onFinger} onState={setPadState} notice={message} />
              {/* One slot of fixed height for the link and for the ID number form: opening it never moves the pad. */}
              <div className="flex min-h-64 w-full xs:min-h-72 flex-col items-center">
                <AnimatePresence mode="wait" initial={false}>
                  {docOpen ? (
                    <motion.div key="form" className="flex w-full max-w-md flex-col gap-4" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                      <NumberPad label="Tu cédula" value={doc} onChange={(v) => (setDoc(v), setMessage(null))} max={9} onSubmit={identify} submitDisabled={!doc} submitLoading={busy} />
                    </motion.div>
                  ) : (
                    <motion.button key="link" type="button" className="px-8 py-5 text-xl text-soft-light underline decoration-soft-light/40 underline-offset-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={() => setShowDoc(true)}>
                      Es mi primera vez
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>
        )}

        {step === "enroll" && person && <FingerEnroll label={person.label ?? person.name} fresh={registering} loadTemplates={loadTemplates} save={saveFinger} onDone={onEnrolled} />}

        {step === "register" && (
          <>
            <h1 className="text-3xl font-semibold xs:text-4xl">Primera vez</h1>
            <p className="text-lg text-soft-light">No te encontramos. Escribe tu nombre y después registras tu huella; la administradora completará el resto.</p>
            {/* The names come first, at the top: the Android keyboard rises from the bottom and must not cover them. */}
            <div className="grid grid-cols-2 gap-3">
              <Input size="lg" label="Nombre" value={reg.name} onValueChange={(v) => setReg((r) => ({ ...r, name: v }))} maxLength={60} {...nameField} enterKeyHint="next" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), lastRef.current?.focus())} />
              <Input ref={lastRef} size="lg" label="Apellido" value={reg.last_name} onValueChange={(v) => setReg((r) => ({ ...r, last_name: v }))} maxLength={60} {...nameField} enterKeyHint="go" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), reg.name.trim() && reg.last_name.trim() && !busy && startRegister())} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-layer-2 p-4">
              <div>
                <p className="text-sm text-soft-light">Tu cédula</p>
                <p className="text-2xl font-medium">{new Intl.NumberFormat("es-CO").format(Number(doc))}</p>
              </div>
              <Button variant="flat" onPress={() => (setMessage(null), setStep("id"))}>
                Corregir
              </Button>
            </div>
            <p className="text-sm text-soft-light">Revisa que esté bien escrita: con esa cédula quedas registrado.</p>
            <div className="flex flex-col gap-2">
              <p className="flex items-baseline justify-between gap-3 text-base text-soft-light">
                Tu turno
                <span className="text-lg font-medium text-light tabular-nums">{SHIFT_HOURS[shift].replace(/ (am|pm)/g, "$1").replace(" – ", " - ")}</span>
              </p>
              <div role="radiogroup" aria-label="Tu turno" className="grid grid-cols-3 rounded-2xl bg-layer-2 p-1.5">
                {SHIFT_OPTIONS.map((o) => (
                  <button key={o.key} type="button" role="radio" aria-checked={shift === o.key} className="relative isolate flex h-16 touch-manipulation select-none items-center justify-center rounded-xl" onClick={() => setShift(o.key)}>
                    {shift === o.key && <motion.span layoutId="shift-pill" className="absolute inset-0 -z-10 rounded-xl bg-primary" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                    <span className="text-lg font-medium">{o.title}</span>
                  </button>
                ))}
              </div>
            </div>
            {message && <p className="text-error">{message}</p>}
            <div className="flex gap-3">
              <Button className={big} variant="flat" onPress={reset}>
                Cancelar
              </Button>
              <Button
                className={"flex-1 " + big}
                color="primary"
                isLoading={busy}
                isDisabled={!reg.name.trim() || !reg.last_name.trim()}
                onPress={startRegister}
              >
                Siguiente
              </Button>
            </div>
          </>
        )}

        {step === "menu" && person && (
          <>
            <div className="flex items-center gap-4">
              <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-layer-3 text-3xl font-medium">{person.name.charAt(0)}</div>
              <div>
                <h1 className="origin-left text-3xl font-semibold xs:text-4xl" style={{ animation: "name-in 0.8s cubic-bezier(0.2, 0.8, 0.2, 1) 0.15s both" }}>
                  Hola, {person.name}
                </h1>
                <p className="text-lg text-soft-light">
                  Turno {SHIFT_MAP[person.shift].title.toLowerCase()} · {SHIFT_HOURS[person.shift]}
                </p>
                {person.pending && <p className="text-sm text-warning">Tu registro está por aprobar</p>}
              </div>
            </div>

            <div className={day ? "grid gap-4 md:grid-cols-2 md:items-start" : ""}>
              {day ? (
                <div className="flex flex-col divide-y divide-soft-light/10 rounded-2xl bg-layer-2">
                  <div className="flex items-center gap-3 p-4">
                    <IconLogin2 className="shrink-0 text-soft-light" />
                    <div className="flex-1">
                      <p className="text-sm text-soft-light">Llegada</p>
                      <p className="text-lg">{to12h(day.arrival)}</p>
                    </div>
                    {day.late_min > 30 && (
                      <Chip size="sm" color="warning" variant="flat" startContent={<IconAlertTriangle size={14} />}>
                        {hoursMinutes(day.late_min)} tarde
                      </Chip>
                    )}
                  </div>
                  <div className="flex items-center gap-3 p-4">
                    <IconCash className="shrink-0 text-soft-light" />
                    <div className="flex-1">
                      <p className="text-sm text-soft-light">Dinero con el que llegaste</p>
                      <p className="text-lg">{money(day.cash_in)}</p>
                    </div>
                  </div>
                  {day.leave && (
                    <div className="flex items-center gap-3 p-4">
                      <IconLogout className="shrink-0 text-soft-light" />
                      <div className="flex-1">
                        <p className="text-sm text-soft-light">Terminaste tu turno</p>
                        <p className="text-lg">{day.leave}</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-2xl bg-layer-2 p-6 text-xl">Aún no has marcado tu llegada hoy.</p>
              )}
              {day && (
                <div className="flex flex-col gap-3 rounded-2xl bg-layer-2 p-4">
                  <p className="flex items-center gap-2 font-medium">
                    <IconReceipt2 size={20} /> Gastos de hoy{day.expenses.length > 0 && ` · ${money(day.expenses.reduce((t, e) => t + e.amount, 0))}`}
                  </p>
                  {day.expenses.length === 0 && <p className="text-sm text-soft-light">Aún no has anotado gastos.</p>}
                  {day.expenses.map((e, i) => (
                    <p key={i} className="flex justify-between gap-3">
                      <span>{e.concept || "Sin detalle"}</span>
                      <span>{money(e.amount)}</span>
                    </p>
                  ))}
                  {!day.leave && !day.lunch && (
                    <div className="flex flex-col gap-3 border-t border-soft-light/10 pt-3">
                      <div className="grid grid-cols-2 gap-3">
                        <MoneyInput label="Monto" value={amount} onValueChange={setAmount} />
                        <Input label="¿En qué fue?" value={concept} onValueChange={setConcept} maxLength={80} />
                      </div>
                      <Button className="h-20 text-xl" variant="flat" isLoading={busy} isDisabled={!n} onPress={addExpense}>
                        Anotar gasto
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
            {message && <p className="text-warning">{message}</p>}
            {notice && (
              <p className="flex items-center gap-2 text-success">
                <IconCheck size={18} />
                {notice}
              </p>
            )}

            {!day && (
              <Button className={big} color="primary" startContent={<IconLogin2 size={36} />} onPress={() => setStep("arrive")}>
                Llegué
              </Button>
            )}
            {day && !day.leave && (
              <p className="text-center text-lg text-soft-light">
                {day.lunch ? "Estás en tu almuerzo: avisa a la administradora cuando vuelvas." : "Para almorzar o al terminar tu turno, avisa a la administradora: ella cuenta tu dinero y registra tu salida."}
              </p>
            )}
            <Button className="h-20 text-xl" variant="light" onPress={reset}>
              Salir
            </Button>
          </>
        )}

        {(step === "arrive" || step === "leave") && (
          <>
            <h1 className="text-3xl font-semibold xs:text-4xl">{step === "arrive" ? "¿Con cuánto dinero llegas?" : "¿Con cuánto dinero te vas?"}</h1>
            <NumberPad money label="Monto en pesos" value={amount} onChange={setAmount} onSubmit={() => act(step === "arrive" ? { action: "arrive", cash_in: n } : { action: "leave", cash_out: n })} submitDisabled={amount === ""} submitLoading={busy} />
            {message && <p className="text-error">{message}</p>}
            <Button className="h-20 text-xl" variant="light" onPress={() => (setAmount(""), setConcept(""), setStep("menu"))}>
              Atrás
            </Button>
          </>
        )}

        {step === "done" && (
          <>
            <h1 className="text-3xl font-semibold xs:text-4xl">{message}</h1>
            <Button className={big} color="primary" onPress={reset}>
              Listo
            </Button>
          </>
        )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
