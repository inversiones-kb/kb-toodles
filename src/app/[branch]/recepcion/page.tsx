"use client";

import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { Button, Chip, Input, Spinner } from "@heroui/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type Row = { id: string; ref: string; supplier: string; stage: string; lines: number; items: string[]; counted: number; recount: number };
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

  useEffect(() => {
    const saved = sessionStorage.getItem(DOC_KEY);
    if (saved) enter(saved).finally(() => setRestoring(false));
    else setRestoring(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (restoring) return <div className="flex min-h-[calc(100dvh-1.5rem)] items-center justify-center"><Spinner size="lg" /></div>;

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
            classNames={{ input: "text-center text-2xl tracking-wider", inputWrapper: `h-16 border-2 ${doc ? "border-primary" : "border-light/40"}` }}
            autoFocus
          />
          {error && <p className="text-center text-sm text-danger">{error}</p>}
          <Button type="submit" color="primary" size="lg" className="h-14 text-base" isLoading={loading} isDisabled={!doc}>Entrar</Button>
        </form>
      ) : (
        <>
          <h1 className="px-1 pt-2 text-lg">Recibir mercancía · {BUSINESS_BRANCH_MAP[branch]?.title}</h1>
          <p className="px-1 text-sm text-soft-light">Hola, {name}. Estos pedidos vienen en camino.</p>
          {!rows.length && <p className="py-10 text-center text-sm text-soft-light">No hay pedidos en camino.</p>}
          {rows.map((o) => (
            <Link key={o.id} href={`/${branch}/recepcion/${o.id}`} className="flex flex-col gap-3 rounded-2xl bg-layer-3 p-4 active:bg-light/10">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium">{o.supplier || "Sin proveedor"}</p>
                  <p className="text-xs text-soft-light">
                    {o.lines} {o.lines === 1 ? "producto" : "productos"}
                    {o.ref ? ` · factura ${o.ref.split(",")[0].trim().replace(/^#/, "")}` : ""}
                  </p>
                </div>
                <Chip size="sm" variant="flat" color={o.recount ? "warning" : o.stage === "COUNTED" ? "success" : o.stage === "SENT" ? "default" : "warning"}>
                  {o.recount ? "Volver a contar" : o.stage === "COUNTED" ? "Contado" : o.stage === "SENT" ? "En camino" : o.counted ? "En curso" : "Por contar"}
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
    </main>
  );
}
