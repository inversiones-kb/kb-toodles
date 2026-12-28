"use client";

import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { cleanName } from "@/utils/orders.utils";
import { Button, Chip, Input, Modal, ModalContent, Spinner } from "@heroui/react";
import { IconRosetteDiscountCheckFilled, IconTruckDelivery } from "@tabler/icons-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import useReceptionSignal from "@/hooks/useReceptionSignal";
import { toast } from "sonner";

type Row = { id: string; ref: string; supplier: string; stage: string; lines: number; items: string[]; counted: number; recount: number; added: number; solved: number; rephoto: number; aside: number };
const DOC_KEY = "reception_doc";

/** What is on its way to this store's warehouse. The employee identifies with their ID number, no login. */
export default function ReceptionList() {
  const branch = useParams().branch as BusinessBranch;
  const [doc, setDoc] = useState("");
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // A saved ID number is being checked: show the spinner, not the form.
  const [restoring, setRestoring] = useState(true);
  // An order still on its way opens a sheet here: the counting page is only for counting.
  const [sheet, setSheet] = useState<Row | null>(null);
  const [open, setOpen] = useState(false);
  const [arriving, setArriving] = useState(false);

  const enter = async (value: string) => {
    setLoading(true);
    setError("");
    try {
      const d = await fetch("/api/reception", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, doc_number: value }) }).then((r) => r.json());
      if (!d.success) throw new Error(d.message);
      sessionStorage.setItem(DOC_KEY, value);
      setName(d.name);
      setRows(d.orders);
    } catch (e) {
      sessionStorage.removeItem(DOC_KEY);
      setError(e instanceof Error && e.message ? e.message : "Error de red");
    } finally {
      setLoading(false);
    }
  };

  // "Ya llegó": it stamps the time and the employee (their ID number links to payroll).
  const arrive = async (order: Row) => {
    setArriving(true);
    try {
      const d = await fetch(`/api/reception/${order.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, doc_number: sessionStorage.getItem(DOC_KEY), action: "arrive" }) }).then((r) => r.json());
      if (!d.success) throw new Error();
      setRows((all) => all && all.map((o) => (o.id === order.id ? { ...o, stage: "ARRIVED" } : o)));
      setSheet({ ...order, stage: "ARRIVED" });
    } catch {
      toast.error("No se pudo avisar. Intenta de nuevo.");
    } finally {
      setArriving(false);
    }
  };

  // New orders and requests show up on their own.
  useReceptionSignal(rows ? [branch] : [], async () => {
    const saved = sessionStorage.getItem(DOC_KEY);
    const d = await fetch("/api/reception", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, doc_number: saved }) }).then((r) => r.json()).catch(() => null);
    if (d?.success) setRows(d.orders);
  });

  useEffect(() => {
    const saved = sessionStorage.getItem(DOC_KEY);
    if (saved) enter(saved).finally(() => setRestoring(false));
    else setRestoring(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (restoring) return <div className="flex min-h-[calc(100dvh-1.5rem)] items-center justify-center"><Spinner size="lg" color="default" /></div>;

  return (
    <main className={`mx-auto flex max-w-xl flex-col gap-3 ${rows ? "" : "min-h-[calc(100dvh-1.5rem)] justify-center pb-16"}`}>
      {!rows ? (
        <form
          className="flex flex-col gap-5 rounded-3xl bg-layer-3 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (doc) enter(doc);
          }}
        >
          <div className="text-center">
            <h1 className="text-xl">Recibir mercancía</h1>
            <p className="text-sm text-soft-light">{BUSINESS_BRANCH_MAP[branch]?.title}</p>
          </div>
          <Input
            aria-label="Tu cédula"
            placeholder="Tu cédula"
            inputMode="numeric"
            size="lg"
            value={doc}
            onValueChange={(v) => {
              setDoc(v.replace(/\D/g, ""));
              setError("");
            }}
            variant="bordered"
            classNames={{ input: "text-center text-2xl tracking-wider", inputWrapper: `h-16 border-2 ${doc ? "border-foreground" : "border-light/40"}` }}
            autoFocus
          />
          {error && <p className="text-center text-sm text-danger">{error}</p>}
          <Button type="submit" size="lg" className={`h-14 text-base ${MAIN_BUTTON}`} isLoading={loading} isDisabled={!doc}>Entrar</Button>
        </form>
      ) : (
        <>
          <h1 className="px-1 pt-2 text-lg">Recibir mercancía · {BUSINESS_BRANCH_MAP[branch]?.title}</h1>
          <p className="px-1 text-sm text-soft-light">Hola, {name}. Estos pedidos vienen en camino.</p>
          {!rows.length && <p className="py-10 text-center text-sm text-soft-light">No hay pedidos en camino.</p>}
          {rows.map((o) => (
            <Link
              key={o.id}
              href={`/${branch}/recepcion/${o.id}`}
              onClick={(e) => {
                if (o.stage !== "SENT") return;
                e.preventDefault();
                setSheet(o);
                setOpen(true);
              }}
              className="flex flex-col gap-3 rounded-2xl bg-layer-3 p-4 active:bg-light/10"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium">{o.supplier || "Sin proveedor"}</p>
                  <p className="text-xs text-soft-light">
                    {o.lines} {o.lines === 1 ? "producto" : "productos"}
                    {o.ref ? ` · factura ${o.ref.split(",")[0].trim().replace(/^#/, "")}` : ""}
                  </p>
                </div>
                <Chip size="sm" variant="flat" color={o.recount || o.added || o.rephoto || o.aside ? "warning" : o.stage === "COUNTED" ? "success" : o.stage === "SENT" ? "default" : "warning"}>
                  {o.recount ? "Volver a contar" : o.added ? "Falta contar" : o.rephoto ? "Repetir foto" : o.aside ? (o.aside === 1 ? "Llevar 1 muestra" : `Llevar ${o.aside} muestras`) : o.solved ? "Ver códigos" : o.stage === "COUNTED" ? "Contado" : o.stage === "SENT" ? "En camino" : o.counted ? "En curso" : "Por contar"}
                </Chip>
              </div>
              <ul className="flex flex-col gap-1 border-t border-light/10 pt-3 text-xs text-soft-light">
                {o.items.map((n, i) => (
                  <li key={i} className="truncate">{n}</li>
                ))}
                {o.lines > o.items.length && <li className="opacity-70">y {o.lines - o.items.length} más</li>}
              </ul>
              {o.stage !== "SENT" && <p className="text-xs text-soft-light">{o.counted} de {o.lines} contados</p>}
            </Link>
          ))}
        </>
      )}
      <Modal isOpen={open} onClose={() => setOpen(false)} {...SHEET}>
        <ModalContent className="items-center gap-2 p-4 pt-6 text-center">
          {sheet?.stage === "SENT" ? (
            <>
              <IconTruckDelivery size={80} stroke={1.5} className="text-foreground" />
              <h2 className="px-8 text-xl">¿Ya llegó esta mercancía?</h2>
              <p className="text-sm text-soft-light">{sheet.supplier || "Sin proveedor"}. Toca el botón cuando esté en el depósito.</p>
              <div className="w-full rounded-2xl bg-light/5 p-3 text-left text-sm">
                <p className="mb-1 text-xs uppercase tracking-wide text-soft-light">{sheet.lines} {sheet.lines === 1 ? "producto" : "productos"}</p>
                <ul className="flex flex-col gap-1">
                  {sheet.items.map((n, i) => (
                    <li key={i} className="truncate">{cleanName(n)}</li>
                  ))}
                </ul>
                {sheet.lines > sheet.items.length && <p className="mt-1 text-xs text-soft-light">y {sheet.lines - sheet.items.length} más</p>}
              </div>
              <Button size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`} isLoading={arriving} onPress={() => arrive(sheet)}>Sí, ya llegó</Button>
            </>
          ) : (
            <>
              <IconRosetteDiscountCheckFilled size={96} className="text-success" />
              <h2 className="text-2xl">Llegada anotada</h2>
              <p className="max-w-xs text-sm text-soft-light">Puedes contarla ahora o más tarde. Queda en la lista como &quot;Por contar&quot;.</p>
              <Button as={Link} href={`/${branch}/recepcion/${sheet?.id}`} size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`}>Contar este pedido</Button>
              <Button variant="flat" size="lg" className="h-14 w-full text-base" onPress={() => setOpen(false)}>Volver a los pedidos</Button>
            </>
          )}
        </ModalContent>
      </Modal>
    </main>
  );
}
