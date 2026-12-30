"use client";

import { BusinessBranch } from "@/types/businessBranch.types";
import { Button, Input, Modal, ModalContent, Progress, Spinner, Tab, Tabs } from "@heroui/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconCamera, IconCheck, IconCloudCheck, IconCloudOff, IconEye, IconNote, IconRefresh, IconRosetteDiscountCheckFilled } from "@tabler/icons-react";
import { toast } from "sonner";
import useReceptionSignal from "@/hooks/useReceptionSignal";
import CameraCapture from "@/components/reception/CameraCapture";
import Photo from "@/components/reception/Photo";
import AddFound from "@/components/reception/AddFound";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { canCount } from "@/utils/order-stage";

type Line = { id: string; place?: string; name: string; code: string; adn?: string; group: string; label: string; counted: number | null; recount: boolean; again?: boolean; found?: boolean; extra?: boolean; was?: string; photo: boolean; photo_url?: string; photo_at?: string; rephoto?: boolean; aside?: number; note?: string };
type Data = { order: { ref: string; supplier: string; stage: string; reception: { by: string; done: boolean; redo?: string[] } | null }; lines: Line[] };

const post = (body: object): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Count what arrived, product by product. The box starts empty: a count is typed, never assumed. */
export default function ReceptionOrder() {
  const { branch, id } = useParams<{ branch: BusinessBranch; id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [doc, setDoc] = useState("");
  const router = useRouter();
  const [view, setView] = useState<"all" | "missing" | "asked" | "samples">("all");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [finishing, setFinishing] = useState(false);
  const [editing, setEditing] = useState("");
  const [camera, setCamera] = useState("");
  const [finished, setFinished] = useState<"" | "count" | "recount">("");
  const [zoom, setZoom] = useState("");
  // Photos: shown at once from the phone, sent in the background; "failed" lets her retry.
  const [photos, setPhotos] = useState<Record<string, { url?: string; state: "sending" | "done" | "error" }>>({});
  // Every typed number is sent on its own, right away (after a short pause): nobody saves by hand.
  const latest = useRef(counts);
  latest.current = counts;
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);
  const uploads = useRef(new Set<Promise<boolean>>());

  useEffect(() => {
    const saved = sessionStorage.getItem("reception_doc");
    if (!saved) return router.replace(`/${branch}/recepcion`);
    setDoc(saved);
    fetch(`/api/reception/${id}`, post({ branch, doc_number: saved, action: "get" }))
      .then((r) => r.json())
      .then((d: Data & { success: boolean; message?: string }) => {
        if (!d.success) return setError(d.message ?? "No se pudo cargar");
        // Not arrived yet: that is marked on the list.
        if (d.order.stage === "SENT") return router.replace(`/${branch}/recepcion`);
        setData(d);
        // Samples to take: that is what she came for.
        if (d.lines.some((l) => l.aside)) setView("samples");
        setCounts(Object.fromEntries(d.lines.filter((l) => l.counted !== null).map((l) => [l.id, String(l.counted)])));
      })
      .catch(() => setError("Error de red"));
  }, [id, branch, router]);

  // The admin asks for things while she counts: they show up on their own.
  const news = async () => {
    // Something of hers is still going up: look again in a moment.
    if (busy.current || pending.current.size || uploads.current.size) return void setTimeout(news, 1000);
    const d: (Data & { success: boolean }) | null = await fetch(`/api/reception/${id}`, post({ branch, doc_number: doc, action: "get" })).then((r) => r.json()).catch(() => null);
    if (!d?.success || busy.current || pending.current.size || uploads.current.size) return;
    const before = new Map((data?.lines ?? []).map((l) => [l.id, l]));
    const asked = d.lines.filter((l) => {
      const p = before.get(l.id);
      return (l.recount && !p?.recount) || (l.rephoto && !p?.rephoto) || (l.aside && !p?.aside) || (l.note && !p?.note) || (l.was && !p?.was);
    });
    // A new request for a photo forgets the one sent from here.
    setPhotos((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !asked.some((l) => l.id === k && l.rephoto))));
    // Same photo, same link: a new signed link would reload the thumbnail for nothing.
    setData({ ...d, lines: d.lines.map((l) => (before.get(l.id)?.photo_url && before.get(l.id)!.photo_at === l.photo_at ? { ...l, photo_url: before.get(l.id)!.photo_url } : l)) });
    setCounts(Object.fromEntries(d.lines.filter((l) => l.counted !== null).map((l) => [l.id, String(l.counted)])));
  };
  useReceptionSignal(doc ? [branch] : [], news);

  const lines = data?.lines ?? [];
  // A photo counts as soon as it is taken; only a failed upload takes it back.
  const hasPhoto = (l: Line) => (photos[l.id] ? photos[l.id].state !== "error" : l.photo);
  const filled = (l: Line) => counts[l.id] !== undefined && counts[l.id] !== "";
  // "Listo" = counted and with its photo: one number for the employee, not two.
  // Asked for another photo and none sent from here yet.
  const needsPhoto = (l: Line) => !!l.rephoto && (!photos[l.id] || photos[l.id].state === "error");
  // What the administrator marked: these stand out so both find them at once.
  const toTake = (l: Line) => !!l.aside;
  const review = (l: Line) => l.recount || needsPhoto(l) || !!l.note || !!l.was;
  const flagged = (l: Line) => review(l) || toTake(l);
  const asked = lines.filter(review).length;
  const samples = lines.filter((l) => !!l.aside).length;
  // With nothing left to look at, that tab goes away.
  const shown = (view === "asked" && !asked) || (view === "samples" && !samples) ? "all" : view;
  const ready = lines.filter((l) => filled(l) && hasPhoto(l)).length;
  const missing = lines.length - ready;
  // The button lights up once and stays lit while things go up; only a gap or a failure turns it off.
  const done = !!data?.order.reception?.done;
  const celebrate = missing === 0 && status !== "error" && !done;
  const groups = useMemo(() => {
    const m = new Map<string, Line[]>();
    for (const l of lines) if (shown === "all" || l.id === editing || (shown === "asked" ? review(l) : shown === "samples" ? !!l.aside : !(counts[l.id] !== undefined && counts[l.id] !== "" && hasPhoto(l)))) m.set(l.group || "Otros", [...(m.get(l.group || "Otros") ?? []), l]);
    return [...m];
  }, [lines, counts, shown, editing, photos]);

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
    // While failing, the retries keep showing "no connection" instead of blinking.
    setStatus((s) => (s === "error" ? s : "saving"));
    try {
      const body = { branch, doc_number: doc, action: "save", done, counts: Object.fromEntries(ids.map((i) => [i, Math.max(0, Number(latest.current[i].replace(",", ".")) || 0)])) };
      const res = await fetch(`/api/reception/${id}`, { ...post(body), keepalive: true });
      // Finished or reviewed meanwhile: show what is stored.
      if (res.status === 409) {
        window.location.reload();
        return false;
      }
      const d = await res.json();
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
      return false;
    }
    return true;
  };

  const change = (lineId: string, value: string) => {
    setCounts((c) => ({ ...c, [lineId]: value }));
    if (value === "") return;
    setData((d) => {
      if (!d) return d;
      // Same rule as the server: typing a recount reopens that line until she finishes again.
      const r = d.order.reception;
      const again = d.lines.find((l) => l.id === lineId)?.recount && (r?.done || r?.redo?.length);
      const order = again ? { ...d.order, reception: { by: r!.by, done: false, redo: [...(r!.redo ?? []), lineId] } } : d.order;
      return { order, lines: d.lines.map((l) => (l.id === lineId ? { ...l, recount: false } : l)) };
    });
    pending.current.add(lineId);
    latest.current = { ...latest.current, [lineId]: value };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 500);
  };

  const addFound = async (found: { count: number; name: string; image: string }) => {
    const ok = await fetch(`/api/reception/${id}`, post({ branch, doc_number: doc, action: "add", ...found })).then((r) => r.json()).then((d) => !!d.success).catch(() => false);
    if (ok) await news();
    return ok;
  };
  const drop = async (lineId: string) => {
    await fetch(`/api/reception/${id}`, post({ branch, doc_number: doc, action: "remove", line_id: lineId })).catch(() => {});
    await news();
  };

  const finish = async () => {
    setFinishing(true);
    // Only the products she was asked about again: the sheet says so, not that the whole count is over.
    const again = !!data?.order.reception?.redo?.length;
    // Waits for photos and counts still on their way.
    const sent = await Promise.all(uploads.current);
    while (busy.current) await new Promise((r) => setTimeout(r, 100));
    if (sent.every(Boolean) && (await flush(true))) {
      setData((d) => d && { ...d, order: { ...d.order, reception: { by: d.order.reception?.by ?? "", done: true } } });
      setFinished(again ? "recount" : "count");
    }
    setFinishing(false);
  };

  // Leaving or locking the phone sends what is still waiting.
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && pending.current.size && flush();
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="p-4 text-sm text-danger">{error}</p>;
  if (!data) return <div className="flex min-h-[calc(100dvh-1.5rem)] items-center justify-center"><Spinner size="lg" color="default" /></div>;
  const stage = data.order.stage;
  const open = stage === "ARRIVED" || stage === "COUNTED";
  // The order's reference often repeats one number per store: show each once.
  const refs = [...new Set((data.order.ref ?? "").split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean))].join(" · ");

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 pb-40">
      <header className="sticky top-0 z-10 -mx-3 -mt-3 flex flex-col gap-3 border-b border-light/10 bg-background/95 px-3 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Link href={`/${branch}/recepcion`} aria-label="Volver a los pedidos en camino" className="-ml-1 p-1 text-2xl leading-none text-soft-light">←</Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-medium">{data.order.supplier || "Sin proveedor"}</h1>
            {refs && <p className="truncate text-xs text-soft-light">Factura {refs}</p>}
          </div>
          {/* Always the same box, so saving never moves anything. */}
          <span role="status" aria-label={status === "saving" ? "Guardando" : status === "error" ? "Sin conexión, reintentando" : status === "saved" ? "Guardado" : undefined} className="flex size-7 shrink-0 items-center justify-center">
            {status === "saving" ? <Spinner size="sm" color="default" /> : status === "error" ? <IconCloudOff size={22} className="text-danger" /> : status === "saved" ? <IconCloudCheck size={22} className="text-success" /> : null}
          </span>
        </div>
        {open && (
          <>
            <div className="flex items-center gap-3">
              <Progress aria-label="Productos listos" size="sm" color="success" value={ready} maxValue={lines.length || 1} />
              <span className="shrink-0 text-xs text-soft-light">{ready} de {lines.length} listos</span>
            </div>
            <Tabs aria-label="Productos a mostrar" fullWidth size="sm" selectedKey={shown} onSelectionChange={(k) => setView(k as typeof view)}>
              <Tab key="all" title={`Todos (${lines.length})`} />
              {(missing > 0 || !samples) && <Tab key="missing" title={`Faltan (${missing})`} />}
              {asked > 0 && <Tab key="asked" title={<span className="text-warning">Revisar ({asked})</span>} />}
              {samples > 0 && <Tab key="samples" title={<span className="text-warning">Muestras ({samples})</span>} />}
            </Tabs>
          </>
        )}
      </header>
      {!open && <p className="rounded-xl bg-warning/10 p-3 text-sm">Este pedido ya fue revisado: solo puedes mirarlo.</p>}
      {groups.map(([group, ls]) => (
        <section key={group} className="flex flex-col gap-2">
          {new Set(lines.map((l) => l.group || "Otros")).size > 1 && <h2 className="px-1 pt-2 text-xs uppercase text-soft-light">{group}</h2>}
          {ls.map((l) => {
            const v = counts[l.id] ?? "";
            const url = photos[l.id]?.url ?? l.photo_url;
            const sending = photos[l.id]?.state === "sending";
            const failed = photos[l.id]?.state === "error";
            const editable = open && canCount(data.order.reception, l);
            // Asked for another photo: the button opens the camera until one is sent.
            const retake = open && needsPhoto(l);
            return (
              <div key={l.id} className={`flex items-center gap-3 rounded-2xl p-3 ${flagged(l) ? "bg-warning/10" : "bg-layer-3"}`}>
                {/* The photo is the button: empty it opens the camera, taken it opens big (and can be changed there). */}
                <button
                  type="button"
                  aria-label={failed ? `Repetir la foto de ${l.name}` : url ? `Ver la foto de ${l.name}` : `Tomar la foto de ${l.name}`}
                  disabled={sending || (!editable && !retake && !url)}
                  onClick={() => (url && !failed && !retake ? setZoom(l.id) : setCamera(l.id))}
                  className={`relative flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl ${failed ? "border-2 border-danger text-danger" : retake ? "border-2 border-warning" : url ? "" : "border-2 border-dashed border-light/40 text-soft-light"}`}
                >
                  {url ? (
                    <Photo src={url} className={`size-full ${sending || failed || retake ? "opacity-40" : ""}`} />
                  ) : hasPhoto(l) && !retake ? (
                    <IconCheck size={24} className="text-success" />
                  ) : (
                    <IconCamera size={24} />
                  )}
                  {sending && <Spinner color="default" size="sm" className="absolute" />}
                  {failed && <IconRefresh size={24} className="absolute" />}
                  {retake && !failed && !sending && <IconCamera size={28} className="absolute text-warning" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">
                    {l.place && <span className="mr-1.5 rounded-md bg-primary/15 px-1.5 py-0.5 text-xs font-semibold text-primary">{l.place}</span>}
                    {l.name}
                  </p>
                  {/* A product that was not on the list: its code is what the label needs. */}
                  {l.adn && l.adn !== l.name && <p className="text-xs text-soft-light">{l.adn}</p>}
                  {/* Big: it is what he writes on the label. */}
                  {l.code && <p className={`my-1 w-fit rounded-lg px-2 py-0.5 text-xl font-semibold tabular-nums tracking-wide ${l.extra ? "bg-success/15 text-success" : "bg-light/10"}`}>{l.code}</p>}
                  {/* His doubt, answered: which product it was and the code for its label. */}
                  {l.was && <p className="mt-1 rounded-md bg-success/15 px-2 py-1 text-xs text-success">Lo que agregaste como «{l.was}» es este. Etiqueta con <b>{l.code}</b></p>}
                  {l.found && <p className="text-xs text-warning">No estaba en la lista</p>}
                  {l.found && !done && (
                    <button type="button" className="mt-1 text-xs text-soft-light underline" onClick={() => drop(l.id)}>Quitar</button>
                  )}
                  {l.recount && <p className="mt-1 mr-1 inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs text-warning"><IconRefresh size={14} className="shrink-0" /> {l.again ? "Volver a contar" : "Falta contar"}</p>}
                  {retake && <p className="mt-1 mr-1 inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs text-warning"><IconCamera size={14} className="shrink-0" /> Tomar la foto de nuevo</p>}
                  {toTake(l) && <p className="mt-1 mr-1 inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs text-warning"><IconEye size={14} className="shrink-0" /> Llevar {l.aside === 1 ? "1 unidad" : `${l.aside} unidades`} a la administradora</p>}
                  {l.note && <p className="mt-1 flex gap-1 text-xs text-warning"><IconNote size={14} className="mt-px shrink-0" /> Nota: {l.note}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-center gap-1">
                  {editable ? (
                    <Input
                      aria-label={`Contado de ${l.name}`}
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      maxLength={5}
                      value={v}
                      onValueChange={(x) => change(l.id, x.replace(/[^\d.,]/g, ""))}
                      onFocus={() => setEditing(l.id)}
                      onBlur={() => setEditing("")}
                      className={String(v).length > 4 ? "w-24" : "w-20"}
                      variant="bordered"
                      classNames={{ input: "text-center text-xl", inputWrapper: `h-14 border-2 data-[focus=true]:border-foreground data-[focus=true]:hover:border-foreground ${l.recount ? "border-warning data-[hover=true]:border-warning" : filled(l) && hasPhoto(l) ? "border-success data-[hover=true]:border-success" : "border-light/40"}` }}
                    />
                  ) : (
                    // Locked: a plain tile, so it does not look like something to type in.
                    <p className="flex h-14 min-w-20 items-center justify-center rounded-xl bg-light/10 px-2 text-xl">{v || "–"}</p>
                  )}
                  <span className="max-w-20 truncate text-[11px] text-soft-light">{l.label}</span>
                </div>
              </div>
            );
          })}
        </section>
      ))}
      {open && <AddFound send={addFound} />}
      {shown === "missing" && !groups.length && <p className="py-6 text-center text-sm text-soft-light">Ya contaste todo.</p>}

      {open && (
        <div className="fixed inset-x-0 bottom-0 flex flex-col gap-2 border-t border-light/10 bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {done && missing === 0 ? (
            // Sent: nothing left to do here but go back.
            <>
              {samples > 0 ? (
                // Not finished yet: the white button alone would say the work is over.
                <div className="mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl bg-warning/10 p-3 text-warning">
                  <IconEye size={28} className="shrink-0" />
                  <p className="text-sm"><b className="block text-base">Falta llevar {samples === 1 ? "1 muestra" : `${samples} muestras`}</b>{samples === 1 ? "Llévala" : "Llévalas"} a la administradora para poder avanzar.</p>
                </div>
              ) : (
                <p className="flex items-center justify-center gap-1 text-sm text-success"><IconCheck size={18} /> Conteo enviado</p>
              )}
              <Button as={Link} href={`/${branch}/recepcion`} variant={samples > 0 ? "flat" : "solid"} className={`mx-auto h-14 w-full max-w-xl text-base ${samples > 0 ? "" : MAIN_BUTTON}`}>Volver a los pedidos</Button>
            </>
          ) : (
            <>
              {/* Everything ready: the button grows, glows and says what to do. */}
              {celebrate && <p className="text-center text-sm text-success">Todo listo. Toca para terminar.</p>}
              <Button
                className={`mx-auto w-full max-w-xl transition-all ${celebrate ? "h-16 text-lg font-semibold shadow-[0_0_24px] shadow-success/50" : "h-12"}`}
                startContent={celebrate && !finishing ? <IconCheck size={24} stroke={3} /> : null}
                color="success" isLoading={finishing} isDisabled={missing > 0 || status === "error"} onPress={finish}>
                {missing > 0 ? `${missing === 1 ? "Falta 1 producto" : `Faltan ${missing} productos`}` : status === "error" ? "Sin conexión, reintentando" : "Terminar conteo"}
              </Button>
            </>
          )}
        </div>
      )}
      {/* Finishing gets the same sheet as the arrival. Closing it any way leaves the count; after a recount it stays on the order, still being worked on. */}
      <Modal isOpen={!!finished} onClose={() => (finished === "recount" ? setFinished("") : router.replace(`/${branch}/recepcion`))} {...SHEET}>
        <ModalContent className="items-center gap-2 p-4 pt-6 text-center">
          <IconRosetteDiscountCheckFilled size={96} className="text-success" />
          <h2 className="text-2xl">{finished === "recount" ? "Listo, enviado" : "Conteo terminado"}</h2>
          <p className="max-w-xs text-sm text-soft-light">{finished === "recount" ? "El administrador va a revisar lo que acabas de contar." : "Gracias. El administrador lo va a revisar."}</p>
          {finished === "recount" ? (
            <Button size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`} onPress={() => setFinished("")}>Entendido</Button>
          ) : (
            <Button as={Link} href={`/${branch}/recepcion`} size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`}>Volver a los pedidos</Button>
          )}
        </ModalContent>
      </Modal>
      <Modal isOpen={!!zoom} onClose={() => setZoom("")} placement="center" backdrop="blur" classNames={{ base: "m-3 w-auto max-w-none", closeButton: "end-3 top-3 z-10 bg-background/80 text-xl" }}>
        <ModalContent className="p-2">
          {zoom && <Photo src={photos[zoom]?.url ?? lines.find((l) => l.id === zoom)?.photo_url ?? ""} alt="Foto de la muestra" fit="object-contain" className="aspect-[4/5] w-[min(calc(100vw-2.5rem),calc(80dvh-11.5rem))] shrink-0 rounded-xl" />}
          {open && lines.some((l) => l.id === zoom && (canCount(data.order.reception, l) || l.rephoto)) && (
            <Button size="lg" variant="flat" className="mt-2 h-14 text-base" startContent={<IconCamera size={20} />} onPress={() => { setCamera(zoom); setZoom(""); }}>
              Cambiar foto
            </Button>
          )}
        </ModalContent>
      </Modal>
      {camera && (
        <CameraCapture
          onClose={() => setCamera("")}
          onCapture={(jpeg) => {
            const lineId = camera;
            setCamera("");
            const up = takePhoto(lineId, jpeg);
            uploads.current.add(up);
            up.finally(() => uploads.current.delete(up));
          }}
        />
      )}
    </main>
  );
}
