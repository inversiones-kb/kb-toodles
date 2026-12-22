"use client";

import { BusinessBranch } from "@/types/businessBranch.types";
import { cleanName } from "@/utils/orders.utils";
import { Button, Input, Spinner } from "@heroui/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconCamera } from "@tabler/icons-react";
import { toast } from "sonner";
import CameraCapture from "@/components/reception/CameraCapture";

type Line = { id: string; name: string; code: string; group: string; label: string; counted: number | null; recount: boolean; photo: boolean };
type Data = { order: { ref: string; supplier: string; stage: string; reception: { by: string; done: boolean } | null }; lines: Line[] };

const post = (body: object): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Count what arrived, product by product. The box starts empty: a count is typed, never assumed. */
export default function ReceptionOrder() {
  const { branch, id } = useParams<{ branch: BusinessBranch; id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [doc, setDoc] = useState("");
  const router = useRouter();
  const [only, setOnly] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [finishing, setFinishing] = useState(false);
  const [editing, setEditing] = useState("");
  const [camera, setCamera] = useState("");
  // Photos: shown at once from the phone, sent in the background; "failed" lets her retry.
  const [photos, setPhotos] = useState<Record<string, { url?: string; state: "sending" | "done" | "error" }>>({});
  // Every typed number is sent on its own, right away (after a short pause): nobody saves by hand.
  const latest = useRef(counts);
  latest.current = counts;
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);

  useEffect(() => {
    const saved = sessionStorage.getItem("reception_doc");
    if (!saved) return router.replace(`/${branch}/recepcion`);
    setDoc(saved);
    fetch(`/api/reception/${id}`, post({ branch, doc_number: saved, action: "get" }))
      .then((r) => r.json())
      .then((d: Data & { success: boolean; message?: string }) => {
        if (!d.success) return setError(d.message ?? "No se pudo cargar");
        setData(d);
        setCounts(Object.fromEntries(d.lines.filter((l) => l.counted !== null).map((l) => [l.id, String(l.counted)])));
      })
      .catch(() => setError("Error de red"));
  }, [id, branch]);

  const lines = data?.lines ?? [];
  const hasPhoto = (l: Line) => photos[l.id]?.state === "done" || (l.photo && photos[l.id]?.state !== "error" && photos[l.id]?.state !== "sending");
  const photoCount = lines.filter(hasPhoto).length;
  const filled = (l: Line) => counts[l.id] !== undefined && counts[l.id] !== "";
  const counted = lines.filter(filled).length;
  const groups = useMemo(() => {
    const m = new Map<string, Line[]>();
    for (const l of lines) if (!only || !(counts[l.id] !== undefined && counts[l.id] !== "" && hasPhoto(l)) || l.id === editing) m.set(l.group || "Otros", [...(m.get(l.group || "Otros") ?? []), l]);
    return [...m];
  }, [lines, counts, only, editing, photos]);

  const flush = async (done?: boolean): Promise<boolean> => {
    clearTimeout(timer.current);
    if (busy.current) {
      timer.current = setTimeout(() => flush(done), 400);
      return false;
    }
    const ids = [...pending.current];
    if (!ids.length && done === undefined) return true;
    pending.current.clear();
    busy.current = true;
    setStatus("saving");
    try {
      const body = { branch, doc_number: doc, action: "save", done, counts: Object.fromEntries(ids.map((i) => [i, Math.max(0, Number(latest.current[i].replace(",", ".")) || 0)])) };
      const d = await fetch(`/api/reception/${id}`, { ...post(body), keepalive: true }).then((r) => r.json());
      if (!d.success) throw new Error(d.message);
      setStatus("saved");
      return true;
    } catch {
      ids.forEach((i) => pending.current.add(i));
      setStatus("error");
      timer.current = setTimeout(() => flush(done), 4000);
      return false;
    } finally {
      busy.current = false;
    }
  };

  // The camera hands back a reduced JPEG; it shows at once and goes up in the background, so counting never waits for it.
  const takePhoto = async (lineId: string, image: string) => {
    setPhotos((p) => ({ ...p, [lineId]: { url: image, state: "sending" } }));
    try {
      const d = await fetch(`/api/reception/${id}`, { ...post({ branch, doc_number: doc, action: "photo", line_id: lineId, image }), keepalive: image.length < 60_000 }).then((r) => r.json());
      if (!d.success) throw new Error();
      setPhotos((p) => ({ ...p, [lineId]: { url: image, state: "done" } }));
    } catch {
      setPhotos((p) => ({ ...p, [lineId]: { url: image, state: "error" } }));
      toast.error("No se pudo enviar la foto: toca el botón para repetirla");
    }
  };

  const change = (lineId: string, value: string) => {
    setCounts((c) => ({ ...c, [lineId]: value }));
    if (value === "") return;
    setData((d) => d && { ...d, lines: d.lines.map((l) => (l.id === lineId ? { ...l, recount: false } : l)) });
    pending.current.add(lineId);
    latest.current = { ...latest.current, [lineId]: value };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 500);
  };

  const finish = async () => {
    setFinishing(true);
    if (await flush(true)) toast.success("Conteo terminado");
    setFinishing(false);
  };

  const [arriving, setArriving] = useState(false);
  // "Ya llegó": the first step. It stamps the time and the employee (their ID number links to payroll).
  const arrive = async () => {
    setArriving(true);
    try {
      const d = await fetch(`/api/reception/${id}`, post({ branch, doc_number: doc, action: "arrive" })).then((r) => r.json());
      if (!d.success) throw new Error();
      setData((x) => x && { ...x, order: { ...x.order, stage: "ARRIVED" } });
    } catch {
      toast.error("No se pudo avisar. Intenta de nuevo.");
    } finally {
      setArriving(false);
    }
  };

  // Leaving or locking the phone sends what is still waiting.
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && pending.current.size && flush();
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="p-4 text-sm text-danger">{error}</p>;
  if (!data) return <div className="flex min-h-[calc(100dvh-1.5rem)] items-center justify-center"><Spinner size="lg" /></div>;
  const stage = data.order.stage;
  const open = stage === "SENT" || stage === "ARRIVED" || stage === "COUNTED";
  const waitingArrival = stage === "SENT";
  // The order's reference often repeats one number per store: show each once.
  const refs = [...new Set((data.order.ref ?? "").split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean))].join(" · ");

  return (
    <main className={`mx-auto flex max-w-xl flex-col gap-3 ${waitingArrival ? "min-h-[calc(100dvh-1.5rem)]" : "pb-40"}`}>
      <header className="sticky top-0 z-10 -mx-3 -mt-3 flex items-center gap-3 border-b border-light/10 bg-background/95 px-3 py-3 backdrop-blur">
        <Link href={`/${branch}/recepcion`} aria-label="Volver a los pedidos en camino" className="-ml-1 p-1 text-2xl leading-none text-soft-light">←</Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase leading-none tracking-wide text-soft-light">Proveedor</p>
          <h1 className="mt-1 truncate text-base font-medium">{data.order.supplier || "Sin proveedor"}</h1>
        </div>
        {refs && (
          <div className="text-right">
            <p className="text-xs uppercase leading-none tracking-wide text-soft-light">Factura</p>
            <p className="mt-1 text-base">{refs}</p>
          </div>
        )}
      </header>
      {!open && <p className="rounded-xl bg-warning/10 p-3 text-sm">Este pedido ya fue revisado: solo puedes mirarlo.</p>}
      {waitingArrival && (
        <div className="m-auto flex w-full max-w-sm flex-col gap-4 rounded-3xl bg-layer-3 p-6 text-center">
          <h2 className="text-lg">¿Ya llegó esta mercancía?</h2>
          <p className="text-sm text-soft-light">Toca el botón cuando esta mercancía esté en el depósito. Después podrás contarla.</p>
          <div className="rounded-2xl bg-light/5 p-3 text-left text-sm">
            <p className="mb-1 text-xs uppercase tracking-wide text-soft-light">{lines.length} {lines.length === 1 ? "producto" : "productos"}</p>
            <ul className="flex flex-col gap-1">
              {lines.slice(0, 6).map((l) => (
                <li key={l.id} className="truncate">{cleanName(l.name)}</li>
              ))}
            </ul>
            {lines.length > 6 && <p className="mt-1 text-xs text-soft-light">y {lines.length - 6} más</p>}
          </div>
          <Button color="primary" size="lg" className="h-14 text-base" isLoading={arriving} onPress={arrive}>Sí, ya llegó</Button>
        </div>
      )}

      {!waitingArrival && groups.map(([group, ls]) => (
        <section key={group} className="flex flex-col gap-2">
          <h2 className="px-1 pt-2 text-xs uppercase text-soft-light">{group}</h2>
          {ls.map((l) => {
            const v = counts[l.id] ?? "";
            return (
              <div key={l.id} className="flex items-center gap-3 rounded-2xl bg-layer-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">{l.name}</p>
                  <p className="text-xs text-soft-light">{l.code}</p>
                  {l.recount && <p className="mt-1 inline-block rounded-md bg-warning/15 px-2 py-0.5 text-xs text-warning">Volver a contar</p>}
                  {open && (
                    <div className="mt-2 flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="flat"
                        color={photos[l.id]?.state === "error" ? "danger" : hasPhoto(l) ? "success" : "default"}
                        isLoading={photos[l.id]?.state === "sending"}
                        startContent={<IconCamera size={16} />}
                        onPress={() => setCamera(l.id)}
                      >
                        Foto de la muestra
                      </Button>
                      {photos[l.id]?.url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photos[l.id].url} alt="" className="size-9 rounded-lg object-cover" />
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-center gap-1">
                  <Input
                    aria-label={`Contado de ${l.name}`}
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={v}
                    isDisabled={!open}
                    onValueChange={(x) => change(l.id, x.replace(/[^\d.,]/g, ""))}
                    onFocus={() => setEditing(l.id)}
                    onBlur={() => setEditing("")}
                    className="w-28"
                    variant="bordered"
                    classNames={{ input: "text-center text-xl", inputWrapper: `h-14 border-2 ${v === "" ? "border-light/40" : "border-primary"}` }}
                  />
                  <span className="text-[11px] text-soft-light">{l.label}</span>
                </div>
              </div>
            );
          })}
        </section>
      ))}
      {only && !groups.length && <p className="py-6 text-center text-sm text-soft-light">Ya contaste todo.</p>}

      {open && !waitingArrival && (
        <div className="fixed inset-x-0 bottom-0 flex flex-col gap-2 border-t border-light/10 bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex w-full max-w-xl items-center justify-between text-xs text-soft-light">
            <span>
              {counted} de {lines.length} contados · {photoCount} fotos ·{" "}
              <span className={status === "error" ? "text-danger" : ""}>
                {status === "saving" ? "guardando…" : status === "error" ? "sin conexión, reintentando" : status === "saved" ? "guardado" : "se guarda solo"}
              </span>
            </span>
            <button type="button" className="text-primary" onClick={() => setOnly((o) => !o)}>
              {only ? "Ver todos" : "Ver solo los que faltan"}
            </button>
          </div>
          <Button className="mx-auto h-12 w-full max-w-xl" color="success" isLoading={finishing} isDisabled={counted < lines.length || photoCount < lines.length || status === "saving"} onPress={finish}>
            {data.order.reception?.done ? "Conteo terminado ✓" : "Terminar conteo"}
          </Button>
        </div>
      )}
      {camera && (
        <CameraCapture
          onClose={() => setCamera("")}
          onCapture={(jpeg) => {
            const lineId = camera;
            setCamera("");
            takePhoto(lineId, jpeg);
          }}
        />
      )}
    </main>
  );
}
