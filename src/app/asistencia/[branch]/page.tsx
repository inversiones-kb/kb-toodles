"use client";

import { auth } from "@/firebaseConfig";
import { useAuthStore } from "@/app/context/AuthProvider";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { authFetch } from "@/lib/auth-fetch";
import { identifyFinger, readerUp } from "@/lib/reader";
import { SHIFT_MAP, SHIFT_OPTIONS, type Shift } from "@/types/employee.types";
import { Button, Chip, Input } from "@heroui/react";
import { useParams, useRouter } from "next/navigation";
import { IconAlertTriangle, IconCash, IconCheck, IconLogin2, IconLogout, IconReceipt2, IconUsers } from "@tabler/icons-react";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { hoursMinutes, SHIFT_HOURS, to12h } from "@/utils/payroll";
import { useCallback, useEffect, useRef, useState } from "react";

// The store's attendance post: one defined computer. They identify with their ID number (a fingerprint reader will replace this), mark
// their arrival with the money they came with, note their own expenses, and confirm their exit with the money they leave with.
// The admin authorizes the computer once, from Nómina; without that key nothing here works.

type Day = { arrival: string; late_min: number; cash_in: number; expenses: { amount: number; concept: string }[]; leave: string | null; cash_out: number | null; request: { kind: "END" | "LUNCH_OUT" | "LUNCH_BACK"; at: string } | null; lunch: boolean; breaks: number };
type Person = { name: string; pending: boolean; shift: Shift; doc_number?: number };
type Answer = {
  success: boolean;
  message?: string;
  unknown?: boolean;
  employee?: Person;
  day?: Day | null;
  templates?: { id: string; templates: string[] }[];
  present?: { name: string; arrival: string; leave: string | null }[];
};

const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

export default function AttendancePost() {
  const router = useRouter();
  // The store is known by the computer's key or, on a register's computer, by the cashier who is signed in.
  const [access, setAccess] = useState<{ key: string | null; session: boolean } | null>(null);
  const [doc, setDoc] = useState("");
  const [step, setStep] = useState<"id" | "register" | "menu" | "arrive" | "leave" | "done">("id");
  const [person, setPerson] = useState<Person | null>(null);
  const [day, setDay] = useState<Day | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The app's admin has no store of their own: they choose which one they are registering people for.
  const isAdmin = useAuthStore((s) => s.user?.role === "ADMIN");
  // The store comes from the address, like the login screen: /asistencia/la-fria. The address alone opens nothing: the server checks it
  // against the computer's key or the signed-in user.
  const param = useParams().branch as string;
  const branch = param as BusinessBranch;
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [concept, setConcept] = useState("");
  const [reg, setReg] = useState({ name: "", last_name: "" });
  const [shift, setShift] = useState<Shift | "">("");
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A fingerprint reader on this computer: when it answers, the finger is the way in and the ID number the fallback.
  const [reader, setReader] = useState(false);
  const [method, setMethod] = useState<"huella" | "cedula">("cedula");
  const [present, setPresent] = useState<{ name: string; arrival: string; leave: string | null }[] | null>(null);

  useEffect(() => {
    auth.authStateReady().then(() => setAccess({ key: localStorage.getItem("kiosk_key"), session: !!auth.currentUser }));
  }, []);

  const reset = useCallback(() => {
    setStep("id");
    setDoc("");
    setPerson(null);
    setDay(null);
    setAmount("");
    setConcept("");
    setMessage(null);
    setNotice(null);
    setReg({ name: "", last_name: "" });
    setShift("");
    setMethod("cedula");
  }, []);
  // After a result or a minute without touching anything, back to the start so the next person never sees someone else's data.
  useEffect(() => {
    if (idle.current) clearTimeout(idle.current);
    // On a register's computer (a cashier is signed in) the post hands the screen back to the register when it is done or left alone.
    const toRegister = () => router.replace("/");
    if (step === "id") {
      if (access?.session && !isAdmin) idle.current = setTimeout(toRegister, 45_000);
    } else idle.current = setTimeout(step === "done" && access?.session && !isAdmin ? toRegister : reset, step === "done" ? 8_000 : 60_000);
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

  const identify = async () => {
    const a = await send({ action: "lookup", doc_number: doc });
    if (a.unknown) {
      setMessage(null);
      return setStep("register");
    }
    took(a);
    if (a.success) setStep("menu");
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

  // The list of who is on shift, on the first screen: it refreshes while the screen waits.
  useEffect(() => {
    if (!access || step !== "id") return;
    let stop = false;
    const load = () => post({ action: "present" }).then((a) => !stop && a.present && setPresent(a.present));
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, step, branch]);

  useEffect(() => {
    if (!access) return;
    let stop = false;
    const check = () => readerUp().then((ok) => !stop && setReader(ok));
    check();
    const timer = setInterval(check, 5000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [access]);

  // With a reader, wait for a finger on the first screen: the reader's program says whose it is among this store's people.
  useEffect(() => {
    if (!access || !reader || step !== "id") return;
    let cancelled = false;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      while (!cancelled) {
        const candidates = (await post({ action: "templates" })).templates ?? [];
        if (!candidates.length) {
          await pause(5000);
          continue;
        }
        const found = await identifyFinger(candidates).catch(() => null);
        if (cancelled) return;
        if (found?.id) {
          const a = await post({ action: "identify", employee_id: found.id });
          if (cancelled) return;
          if (a.success && a.employee?.doc_number) {
            setMethod("huella");
            setDoc(String(a.employee.doc_number));
            took(a);
            return setStep("menu");
          }
        } else if (found?.reason === "nomatch") setMessage("No te reconocimos. Intenta otra vez o escribe tu cédula.");
        await pause(found ? 1500 : 4000);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, reader, step]);

  if (!access) return null;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    router.replace("/asistencia");
    return null;
  }
  // A computer authorized for one store that opens the other one's address goes to its own.
  const keyBranch = access.key?.split(":")[0];
  if (access.key && !access.session && keyBranch !== branch && BUSINESS_BRANCHES.includes(keyBranch as BusinessBranch)) {
    router.replace(`/asistencia/${keyBranch}`);
    return null;
  }
  if (!access.key && !access.session)
    return (
      <main className="dark flex min-h-dvh items-center justify-center bg-background p-6 text-center text-light">
        <p className="max-w-md text-lg">Este computador no está autorizado como puesto de jornada. Entra con la sesión de caja, o la administradora debe autorizarlo desde Nómina.</p>
      </main>
    );

  const n = Number(amount);
  const big = "h-16 text-lg";

  return (
    <div className="dark min-h-dvh bg-background text-light">
      <main className={step === "id" ? "min-h-dvh" : "mx-auto flex min-h-dvh flex-col justify-center gap-5 p-6 " + (step === "menu" && day ? "max-w-4xl" : "max-w-lg")}>
        {step === "id" && (
          <div className="flex min-h-dvh flex-col md:flex-row">
            <section className="flex flex-1 items-center justify-center p-6">
              <div className="flex w-full max-w-md flex-col gap-5">
                {!access.session && (
                  <Button className="self-start" variant="light" onPress={() => router.push(`/${branch}`)}>
                    ← Iniciar sesión
                  </Button>
                )}
                {access.session && (
                  <Button className="self-start" variant="light" onPress={() => router.replace("/")}>
                    {isAdmin ? "← Volver" : "← Volver a la caja"}
                  </Button>
                )}
                {isAdmin && (
                  <div className="grid grid-cols-2 gap-1 rounded-2xl bg-layer-2 p-1">
                    {BUSINESS_BRANCHES.map((b) => (
                      <Button
                        key={b}
                        className="h-12"
                        radius="lg"
                        color={branch === b ? "primary" : "default"}
                        variant={branch === b ? "solid" : "light"}
                        onPress={() => router.replace(`/asistencia/${b}`)}
                      >
                        {BUSINESS_BRANCH_MAP[b].title}
                      </Button>
                    ))}
                  </div>
                )}
                <h1 className="text-2xl font-medium">Marcar asistencia</h1>
                {reader && <p className="rounded-2xl bg-layer-2 p-4 text-lg">Pon tu dedo en el lector, o escribe tu cédula.</p>}
                <MoneyInput autoFocus label="Tu cédula" size="lg" value={doc} onValueChange={(v) => setDoc(v.slice(0, 9))} onKeyDown={(e) => e.key === "Enter" && doc && !busy && identify()} />
                {message && <p className="text-error">{message}</p>}
                <Button className={big} color="primary" isLoading={busy} isDisabled={!doc} onPress={identify}>
                  Continuar
                </Button>
              </div>
            </section>
            {/* The people of today: its own height and scroll from the first paint (no jump while it loads), and two columns when it fills up. */}
            <aside className="flex h-72 flex-col gap-3 border-t border-soft-light/10 bg-layer-2 p-5 md:h-dvh md:w-96 md:shrink-0 md:border-l md:border-t-0">
              <p className="flex items-center gap-2 font-medium">
                <IconUsers size={20} /> Hoy en la tienda{present && present.length > 0 && <span className="text-soft-light"> · {present.filter((x) => !x.leave).length} en turno</span>}
              </p>
              <div className="grid flex-1 content-start gap-2 overflow-y-auto [grid-template-columns:repeat(auto-fill,minmax(10rem,1fr))]">
                {present === null && Array.from({ length: 4 }, (_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-layer-3" />)}
                {present?.length === 0 && <p className="col-span-full text-sm text-soft-light">Aún no ha llegado nadie hoy.</p>}
                {present?.map((x, i) => (
                  <div key={i} className={"flex flex-col rounded-xl bg-layer-3 px-3 py-2 " + (x.leave ? "text-soft-light" : "")}>
                    <span className="truncate font-medium">{x.name}</span>
                    <span className="text-xs text-soft-light">{x.leave ? `${to12h(x.arrival)} – ${to12h(x.leave)}` : `llegó ${to12h(x.arrival)}`}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}

        {step === "register" && (
          <>
            <h1 className="text-2xl font-medium">Primera vez</h1>
            <p className="text-soft-light">No te encontramos. Solo necesitamos estos datos; la administradora completará el resto.</p>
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
            <div className="grid grid-cols-2 gap-3">
              <Input label="Nombre" value={reg.name} onValueChange={(v) => setReg((r) => ({ ...r, name: v }))} maxLength={60} />
              <Input label="Apellido" value={reg.last_name} onValueChange={(v) => setReg((r) => ({ ...r, last_name: v }))} maxLength={60} />
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm text-soft-light">Tu turno</p>
              <div className="grid grid-cols-1 gap-1 rounded-2xl bg-layer-2 p-1 sm:grid-cols-3">
                {SHIFT_OPTIONS.map((o) => (
                  <Button
                    key={o.key}
                    className="h-auto min-h-16 py-2"
                    radius="lg"
                    color={shift === o.key ? "primary" : "default"}
                    variant={shift === o.key ? "solid" : "light"}
                    onPress={() => setShift(o.key)}
                  >
                    <span className="flex w-full items-center justify-between gap-3 leading-tight sm:flex-col sm:justify-center sm:gap-0">
                      <span className="text-base">{o.title}</span>
                      <span className="text-xs font-normal opacity-70">{SHIFT_HOURS[o.key]}</span>
                    </span>
                  </Button>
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
                isDisabled={!reg.name || !reg.last_name || !shift}
                onPress={async () => {
                  const a = await send({ action: "register", doc_number: doc, ...reg, shift });
                  if (!a.success) return setMessage(a.message ?? "No se pudo registrar.");
                  await identify();
                }}
              >
                Registrarme
              </Button>
            </div>
          </>
        )}

        {step === "menu" && person && (
          <>
            <div className="flex items-center gap-4">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-layer-3 text-xl font-medium">{person.name.charAt(0)}</div>
              <div>
                <h1 className="text-2xl font-medium">Hola, {person.name}</h1>
                <p className="text-sm text-soft-light">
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
                <p className="rounded-2xl bg-layer-2 p-4">Aún no has marcado tu llegada hoy.</p>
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
                      <Button variant="flat" isLoading={busy} isDisabled={!n} onPress={addExpense}>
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
              <Button className={big} color="primary" startContent={<IconLogin2 />} onPress={() => setStep("arrive")}>
                Llegué
              </Button>
            )}
            {day && !day.leave && (
              <p className="text-center text-sm text-soft-light">
                {day.lunch ? "Estás en tu almuerzo: avisa a la administradora cuando vuelvas." : "Para almorzar o al terminar tu turno, avisa a la administradora: ella cuenta tu dinero y registra tu salida."}
              </p>
            )}
            <Button variant="light" onPress={reset}>
              Salir
            </Button>
          </>
        )}

        {(step === "arrive" || step === "leave") && (
          <>
            <h1 className="text-2xl font-medium">{step === "arrive" ? "¿Con cuánto dinero llegas?" : "¿Con cuánto dinero te vas?"}</h1>
            <MoneyInput autoFocus label="Monto en pesos" size="lg" value={amount} onValueChange={setAmount} />
            {message && <p className="text-error">{message}</p>}
            <div className="flex gap-3">
              <Button className={big} variant="flat" onPress={() => (setAmount(""), setConcept(""), setStep("menu"))}>
                Atrás
              </Button>
              <Button
                className={"flex-1 " + big}
                color="primary"
                isLoading={busy}
                isDisabled={amount === ""}
                onPress={() => act(step === "arrive" ? { action: "arrive", cash_in: n } : { action: "leave", cash_out: n })}
              >
                Confirmar
              </Button>
            </div>
          </>
        )}

        {step === "done" && (
          <>
            <h1 className="text-2xl font-medium">{message}</h1>
            <Button className={big} color="primary" onPress={reset}>
              Listo
            </Button>
          </>
        )}
      </main>
    </div>
  );
}
