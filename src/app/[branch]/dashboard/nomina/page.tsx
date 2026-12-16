"use client";

import { plain } from "@/utils/text-search";
import { MoneyInput } from "@/components/forms/MoneyInput";
import CardTitle from "@/components/home/CardTitle";
import { authFetch } from "@/lib/auth-fetch";
import { captureTemplate, readerUp } from "@/lib/reader";
import { BUSINESS_BRANCH_MAP, type BusinessBranch } from "@/types/businessBranch.types";
import { SHIFT_MAP, SHIFT_OPTIONS, type Shift } from "@/types/employee.types";
import { EMPLOYEE_SELF_SERVICE, SHIFT_BASE_SALARY } from "@/utils/payroll";
import { Button, Chip, Input, Select, SelectItem } from "@heroui/react";
import { IconCash, IconChevronDown, IconDeviceDesktop } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// Payroll, first step: what each person is paid and who still has to be approved. Only the admin sees this.

type Row = { id: string; name: string; last_name: string; branch: BusinessBranch; shift: Shift; status: string; salary: number; effective: number; shift_salaries: Record<Shift, number>; salary_note: string; phone: string; doc: string };

const FILTERS: ["all" | "nosalary" | "pending" | "former", string, (rows: Row[]) => number][] = [
  ["all", "Activos", (r) => r.filter((x) => x.status !== "TERMINATED").length],
  ["pending", "Por aprobar", (r) => r.filter((x) => x.status === "PENDING").length],
  ["nosalary", "Con adicional", (r) => r.filter((x) => x.status !== "TERMINATED" && x.salary > 0).length],
  ["former", "Anteriores", (r) => r.filter((x) => x.status === "TERMINATED").length],
];

const money = (n: number) => "$" + new Intl.NumberFormat("es-VE").format(n);

function EmployeeCard({ row, onSaved, enrolled }: { row: Row; onSaved: () => void; enrolled: boolean }) {
  const [shift, setShift] = useState<Shift>(row.shift);
  const [salary, setSalary] = useState(row.salary ? String(row.salary) : "");
  const [note, setNote] = useState(row.salary_note);
  // Own salary for the days they work another shift than their usual one (exceptional weeks); empty = the base of that shift.
  const [others, setOthers] = useState<Record<Shift, string>>({ MORNING: row.shift_salaries.MORNING ? String(row.shift_salaries.MORNING) : "", AFTERNOON: row.shift_salaries.AFTERNOON ? String(row.shift_salaries.AFTERNOON) : "", FULL: row.shift_salaries.FULL ? String(row.shift_salaries.FULL) : "" });
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const pending = row.status === "PENDING";
  const base = SHIFT_BASE_SALARY[shift];
  const amount = Number(salary) || 0;
  const dirty = shift !== row.shift || amount !== row.salary || note !== row.salary_note || (Object.keys(others) as Shift[]).some((k) => (Number(others[k]) || 0) !== row.shift_salaries[k]);
  const gap = amount && amount !== base ? " · este empleado " + (amount > base ? "+" : "−") + money(Math.abs(amount - base)) : "";

  const save = async (approve = false) => {
    setBusy(true);
    const res = await authFetch("/api/payroll/employees", {
      method: "PUT",
      body: JSON.stringify({ id: row.id, shift, salary: amount, salary_note: note, shift_salaries: { MORNING: Number(others.MORNING) || 0, AFTERNOON: Number(others.AFTERNOON) || 0, FULL: Number(others.FULL) || 0 }, ...(approve ? { approve: true } : {}) }),
    });
    const data = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo guardar");
    toast.success(approve ? "Aprobado" : "Guardado");
    onSaved();
  };

  // Three captures of the same finger, taken by the reader on THIS computer (it must be the store's own, with its program running).
  const enroll = async () => {
    if (!(await readerUp())) return toast.error("No encuentro el lector en este computador. Abre su programa y conéctalo.");
    const templates: string[] = [];
    try {
      for (let i = 1; i <= 3; i++) {
        setStep(i);
        templates.push(await captureTemplate());
      }
    } catch {
      setStep(0);
      return toast.error("No se pudo leer la huella. Intenta de nuevo.");
    }
    setStep(0);
    const res = await authFetch("/api/payroll/fingerprints", { method: "POST", body: JSON.stringify({ employee_id: row.id, templates }) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error(data?.message ?? "No se pudo guardar la huella");
    toast.success("Huella registrada");
    onSaved();
  };
  const removeFinger = async () => {
    if (!confirm(`¿Quitar la huella de ${row.name}? Tendrá que registrarla de nuevo.`)) return;
    await authFetch("/api/payroll/fingerprints?employee_id=" + row.id, { method: "DELETE" });
    onSaved();
  };

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <p className="text-xs text-soft-light">
        {BUSINESS_BRANCH_MAP[row.branch]?.title} · {row.doc}
        {row.phone && " · " + row.phone}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Turno" size="sm" selectedKeys={[shift]} disallowEmptySelection onSelectionChange={(k) => {
            // The amounts follow the shifts: what they earn in the new usual shift becomes "Sueldo propio", and the old one moves to its own box.
            const next = [...k][0] as Shift;
            if (!next || next === shift) return;
            setOthers((o) => ({ ...o, [shift]: salary, [next]: "" }));
            setSalary(others[next]);
            setShift(next);
          }}>
          {SHIFT_OPTIONS.map((o) => (
            <SelectItem key={o.key}>{o.title}</SelectItem>
          ))}
        </Select>
        <MoneyInput
          label="Sueldo propio (COP), solo si es distinto a la base"
          size="sm"
          value={salary}
          onValueChange={setSalary}
          description={"Si lo dejas vacío gana la base del turno " + SHIFT_MAP[shift].title + ": " + money(base) + gap}
        />
        <Input label="Motivo si es distinto a la base" size="sm" value={note} onValueChange={setNote} maxLength={200} />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-xs text-soft-light">Solo para semanas especiales: si un día trabaja otro turno distinto al suyo, ese día vale este sueldo entre 30. Vacío = la base de ese turno.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["MORNING", "AFTERNOON", "FULL"] as Shift[])
            .filter((k) => k !== shift)
            .map((k) => (
              <MoneyInput
                key={k}
                label={"Sueldo si trabaja solo " + (k === "FULL" ? "turno completo" : k === "MORNING" ? "la mañana" : "la tarde")}
                size="sm"
                value={others[k]}
                onValueChange={(v) => setOthers((o) => ({ ...o, [k]: v }))}
                description={"Vacío: " + money(SHIFT_BASE_SALARY[k])}
              />
            ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="flat" onPress={() => setSalary("")}>
          Volver a la base del turno
        </Button>
        <Button size="sm" variant="flat" isDisabled={step > 0} onPress={enroll}>
          {step > 0 ? `Pon el dedo (${step} de 3)…` : enrolled ? "Volver a registrar huella" : "Registrar huella"}
        </Button>
        {enrolled && (
          <Button size="sm" variant="light" onPress={removeFinger}>
            Quitar huella
          </Button>
        )}
        {pending ? (
          <Button size="sm" color="primary" isLoading={busy} onPress={() => save(true)}>
            Aprobar
          </Button>
        ) : (
          <Button size="sm" color="primary" isLoading={busy} isDisabled={!dirty} onPress={() => save()}>
            Guardar
          </Button>
        )}
      </div>
    </div>
  );
}

// Accordion: one line per person (name, shift, salary, flags); the fields open under it with a smooth height transition.
function EmployeeRow({ row, onSaved, enrolled, open, onToggle }: { row: Row; onSaved: () => void; enrolled: boolean; open: boolean; onToggle: () => void }) {
  const pending = row.status === "PENDING";
  const noSalary = false;
  return (
    <div className="rounded-2xl bg-layer-3">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left">
        <span className="min-w-0 flex-1 truncate font-medium">
          {row.name} {row.last_name}
        </span>
        {pending && (
          <Chip size="sm" color="warning" variant="flat">
            Por aprobar
          </Chip>
        )}
        {row.status === "TERMINATED" && (
          <Chip size="sm" variant="flat">
            Anterior
          </Chip>
        )}
        <span className="text-xs text-soft-light">
          {SHIFT_MAP[row.shift]?.title}
        </span>
        <span className={"w-28 text-right text-sm tabular-nums " + (noSalary ? "text-warning" : "")}>{money(row.effective)}{row.salary > 0 ? " *" : ""}</span>
        <span className="w-4 text-center text-xs" title={enrolled ? "Tiene huella registrada" : "Sin huella"}>
          {enrolled ? "☝" : ""}
        </span>
        <IconChevronDown size={18} className={"text-soft-light transition-transform duration-300 " + (open ? "rotate-180" : "")} />
      </button>
      <div className={"grid transition-[grid-template-rows] duration-300 ease-out " + (open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden" inert={!open}>
          <EmployeeCard row={row} onSaved={onSaved} enrolled={enrolled} />
        </div>
      </div>
    </div>
  );
}

export default function PayrollPage() {
  const branch = useParams().branch as BusinessBranch;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [enrolled, setEnrolled] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "nosalary" | "pending" | "former">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);

  const load = useCallback(async () => {
    authFetch("/api/payroll/fingerprints")
      .then((r) => r.json())
      .then((d) => setEnrolled(d?.enrolled ?? []))
      .catch(() => {});
    const res = await authFetch("/api/payroll/employees");
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return toast.error("No se pudo cargar la nómina");
    setRows(data.employees);
  }, []);
  useEffect(() => {
    load();
    setAuthorized(!!localStorage.getItem("kiosk_key")?.startsWith(branch + ":"));
  }, [load, branch]);

  // This computer becomes the store's attendance post: it keeps the key the server gives. `rotate` cuts off every other computer.
  const authorize = async (rotate = false) => {
    const d = await (await authFetch("/api/payroll/kiosk", { method: "POST", body: JSON.stringify({ branch, rotate }) })).json().catch(() => null);
    if (!d?.key) return toast.error("No se pudo autorizar");
    localStorage.setItem("kiosk_key", d.key);
    setAuthorized(true);
    toast.success(rotate ? "Listo: los demás computadores quedaron sin acceso" : "Este computador es ahora el puesto de jornada");
  };

  const mine = (rows ?? []).filter((r) => r.branch === branch);
  const q = plain(search.trim());
  const rank = (r: Row) => (r.status === "PENDING" ? 0 : r.status === "TERMINATED" ? 3 : r.salary ? 1 : 2);
  const shown = mine
    .filter((r) => (filter === "former" ? r.status === "TERMINATED" : r.status !== "TERMINATED"))
    .filter((r) => (filter === "pending" ? r.status === "PENDING" : filter === "nosalary" ? r.salary > 0 : true))
    .filter((r) => !q || plain(`${r.name} ${r.last_name} ${r.doc}`).includes(q))
    .sort((a, b) => rank(a) - rank(b) || `${a.name} ${a.last_name}`.localeCompare(`${b.name} ${b.last_name}`));

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto rounded-3xl bg-layer-2 p-5">
      <CardTitle Icon={IconCash} title="Nómina · sueldos" />
      {/* The employees' own attendance post is off while the store administrator takes attendance (EMPLOYEE_SELF_SERVICE). */}
      {EMPLOYEE_SELF_SERVICE && (
      <div className="flex flex-col gap-2 rounded-2xl bg-layer-3 p-4">
        <p className="text-sm font-medium">Puesto de jornada de {BUSINESS_BRANCH_MAP[branch]?.title}</p>
        <p className="text-xs text-soft-light">
          Es el computador del local donde cada empleado marca su llegada, su dinero, sus gastos y su salida. Entra a Toodles desde ese computador y autorízalo aquí. Quien llegue por primera vez se
          registra ahí mismo y queda por aprobar.
        </p>
        <div className="flex flex-wrap gap-2">
          {authorized ? (
            <Chip size="sm" variant="flat" color="success" startContent={<IconDeviceDesktop size={14} />}>
              Este computador es el puesto
            </Chip>
          ) : (
            <Button size="sm" variant="flat" startContent={<IconDeviceDesktop size={16} />} onPress={() => authorize()}>
              Autorizar este computador
            </Button>
          )}
          {authorized && (
            <Button size="sm" variant="flat" as="a" href={`/asistencia/${branch}`} target="_blank">
              Abrir el puesto
            </Button>
          )}
          {confirmRotate ? (
            <>
              <span className="self-center text-xs text-warning">Los otros computadores dejarán de poder marcar. ¿Seguro?</span>
              <Button
                size="sm"
                color="warning"
                onPress={() => {
                  setConfirmRotate(false);
                  authorize(true);
                }}
              >
                Sí, quitar acceso
              </Button>
              <Button size="sm" variant="light" onPress={() => setConfirmRotate(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <Button size="sm" variant="light" onPress={() => setConfirmRotate(true)}>
              Quitar el acceso a los demás
            </Button>
          )}
        </div>
      </div>
      )}

      {rows === null && <p className="text-sm text-soft-light">Cargando…</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Input size="sm" className="max-w-64" placeholder="Buscar por nombre o cédula" value={search} onValueChange={setSearch} isClearable onClear={() => setSearch("")} />
        {FILTERS.map(([key, label, n]) => (
          <Button key={key} size="sm" variant={filter === key ? "solid" : "flat"} onPress={() => setFilter(key)}>
            {label} ({n(mine)})
          </Button>
        ))}
      </div>
      <section className="flex flex-col gap-2">
        {shown.map((r) => (
          <EmployeeRow key={r.id} row={r} onSaved={load} enrolled={enrolled.includes(r.id)} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)} />
        ))}
        {rows && !shown.length && <p className="text-sm text-soft-light">{mine.length ? "Nadie coincide con eso." : "Todavía no hay empleados en esta tienda."}</p>}
      </section>
    </div>
  );
}
