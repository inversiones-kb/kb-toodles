"use client";

import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Progress,
  Spinner,
} from "@heroui/react";
import {
  IconDownload,
  IconRefresh,
  IconVideoOff,
  IconVideoPlus,
} from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { authFetch } from "@/lib/auth-fetch";
import { CHANNEL_STRETCH } from "@/utils/clips";

type ClipInfo = {
  status: "none" | "pending" | "done";
  can_request: boolean;
  url?: string;
  start?: string;
  end?: string;
  channel?: number;
  meta?: ClipMeta;
  expired?: boolean;
};
type ClipMeta = {
  caja: number;
  cashier: string;
  opened?: string;
  closed?: string;
  expense?: {
    description: string;
    amount: number;
    currency: string;
    at: string;
    ago?: number;
  };
};
const day = (iso: string) =>
  new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(iso));
const money = (n: number, cur: string) =>
  (cur === "COP" ? "$" : cur + " ") + Math.round(n).toLocaleString("es-CO");
const hm = (iso: string) =>
  new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
const stage =
  "relative w-full aspect-video rounded-xl bg-black/40 flex flex-col items-center justify-center gap-3 text-center p-6";

// The camera's video of a closed shift's count (its last 25 minutes), cut by the store's clipper. Everything about it
// lives here: look for it, ask for it, wait while it is cut, watch it, cut it again. State is per opening (Body mounts
// with the modal), so each visit starts fresh.
export default function ShiftVideoModal({
  balanceId,
  expenseId,
  isOpen,
  onOpenChange,
}: {
  balanceId?: string;
  expenseId?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // a shift's count video, or the video of one expense (3 minutes either side of it): same states, other endpoint
  const base = expenseId
    ? `/api/clips/expense/${expenseId}`
    : `/api/clips/${balanceId}`;
  const title = expenseId ? "Video del gasto" : "Video del cierre";
  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="4xl"
      scrollBehavior="inside"
    >
      <ModalContent>
        {(onClose) => <Body base={base} title={title} onClose={onClose} />}
      </ModalContent>
    </Modal>
  );
}

const chip =
  "rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-foreground whitespace-nowrap";

// What the video is of, most important first: the amount and what it was for (an expense) or the register (a shift's
// count), then who / when as small tags, and last the minutes the video covers.
function Heading({ meta, clip }: { meta: ClipMeta; clip: ClipInfo }) {
  const when = meta.expense?.at ?? meta.closed ?? meta.opened;
  return (
    <>
      {meta.expense ? (
        <div className="flex flex-col">
          <span className="text-2xl font-semibold leading-tight">
            {money(meta.expense.amount, meta.expense.currency)}
          </span>
          <span className="text-base font-normal text-soft-light">
            {meta.expense.description.trim() || "Sin concepto"}
          </span>
        </div>
      ) : (
        <div className="flex flex-col">
          <span className="text-2xl font-semibold leading-tight">
            Caja #{meta.caja}
          </span>
          {meta.cashier ? (
            <span className="text-base font-normal text-soft-light">
              {meta.cashier}
            </span>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {meta.expense ? <span className={chip}>Caja #{meta.caja}</span> : null}
        {meta.expense && meta.cashier ? (
          <span className={chip}>{meta.cashier}</span>
        ) : null}
        {when ? <span className={chip}>{day(when)}</span> : null}
        {meta.expense ? (
          <span className={chip}>Registrado {hm(meta.expense.at)}</span>
        ) : meta.opened && meta.closed ? (
          <span className={chip}>
            Turno {hm(meta.opened)} – {hm(meta.closed)}
          </span>
        ) : null}
        {meta.expense?.ago ? (
          <span className={chip}>Salió hace {meta.expense.ago} min</span>
        ) : null}
      </div>
      {clip.status === "done" ? (
        <span className="text-xs font-normal text-soft-light">
          Video: {hm(clip.start!)} a {hm(clip.end!)}
        </span>
      ) : null}
    </>
  );
}

function Body({
  base,
  title,
  onClose,
}: {
  base: string;
  title: string;
  onClose: () => void;
}) {
  const [clip, setClip] = useState<ClipInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false); // the browser can start playing
  const [failed, setFailed] = useState(false); // the browser could not play it
  const [loaded, setLoaded] = useState(0); // 0..1 of the video already downloaded, 0 until the browser knows its length
  const [ratio, setRatio] = useState(16 / 9); // width / height as it is shown (some ceiling cameras record taller than wide)

  const load = useCallback(async () => {
    try {
      const j = await (await authFetch(base)).json();
      if (j.success) setClip(j.clip);
    } catch {}
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  // while it is being cut, look again: it takes about a minute
  useEffect(() => {
    if (clip?.status !== "pending") return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [clip?.status, load]);

  const ask = async (force: boolean) => {
    setBusy(true);
    try {
      const j = await (
        await authFetch(base, {
          method: "POST",
          body: JSON.stringify({ force }),
        })
      ).json();
      if (!j.success) toast.error(j.message ?? "No se pudo pedir el video");
      else {
        toast.success(
          j.rung
            ? "Pedido enviado: estará listo en un minuto"
            : "Pedido guardado: el servidor lo recogerá en menos de una hora",
        );
        setReady(false);
        setFailed(false);
      }
      await load();
    } catch {
      toast.error("No se pudo pedir el video");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader className="flex flex-col items-start gap-1.5 pr-12">
        <span className="text-xs font-medium uppercase tracking-wide text-soft-light">
          {title}
        </span>
        {clip?.meta ? <Heading meta={clip.meta} clip={clip} /> : null}
      </ModalHeader>

      <ModalBody>
        {!clip ? (
          <div className={stage}>
            <Spinner />
            <p className="text-sm text-soft-light">Buscando el video…</p>
          </div>
        ) : clip.status === "none" ? (
          <div className={stage}>
            <IconVideoOff size={40} className="text-soft-light" />
            <p>
              {clip.expired
                ? "El video ya no está guardado: se borra a los 3 días."
                : clip.can_request
                  ? title === "Video del gasto"
                    ? "Todavía no hay video de este gasto."
                    : "Todavía no hay video de este cierre."
                  : "Esta caja no tiene cámara."}
            </p>
            {clip.expired && clip.can_request ? (
              <p className="text-sm text-soft-light">
                Puedes pedirlo de nuevo mientras el DVR conserve esa hora.
              </p>
            ) : null}
            {clip.can_request ? (
              <Button
                color="primary"
                startContent={<IconVideoPlus size={18} className="shrink-0" />}
                isLoading={busy}
                onPress={() => ask(false)}
              >
                Pedir video
              </Button>
            ) : null}
          </div>
        ) : clip.status === "pending" ? (
          <div className={stage}>
            <Spinner size="lg" />
            <p>Cortando el video de la cámara…</p>
            <p className="text-sm text-soft-light">
              Suele tardar menos de un minuto. Esta ventana se actualiza sola.
            </p>
          </div>
        ) : (
          <div
            className="relative mx-auto max-w-full rounded-xl overflow-hidden bg-black"
            style={{
              aspectRatio: ratio,
              width: `min(100%, calc(72vh * ${ratio}))`,
            }}
          >
            <video
              key={clip.url}
              src={clip.url}
              controls
              autoPlay
              playsInline
              preload="auto"
              className="w-full h-full object-fill"
              onLoadedMetadata={(e) =>
                setRatio(
                  (e.currentTarget.videoWidth / e.currentTarget.videoHeight) *
                    (CHANNEL_STRETCH[clip.channel ?? 0] ?? 1),
                )
              }
              onProgress={(e) => {
                const v = e.currentTarget;
                if (v.duration && v.buffered.length)
                  setLoaded(
                    Math.min(
                      1,
                      v.buffered.end(v.buffered.length - 1) / v.duration,
                    ),
                  );
              }}
              onCanPlay={() => setReady(true)}
              onError={() => setFailed(true)}
            />
            {!ready && !failed ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-black px-8 text-center pointer-events-none">
                <Spinner size="md" />
                <div className="flex flex-col items-center gap-1">
                  <p className="text-base font-medium">Preparando el video…</p>
                  <p className="text-sm text-soft-light">
                    Son unos 200 MB. Empieza a verse en cuanto llegue lo
                    primero.
                  </p>
                </div>
                <div className="w-full max-w-xs flex flex-col gap-1.5">
                  <Progress
                    aria-label="Descarga del video"
                    size="sm"
                    color="primary"
                    isIndeterminate={loaded === 0}
                    value={loaded * 100}
                  />
                  <p className="text-xs text-soft-light tabular-nums">
                    {loaded > 0
                      ? `${Math.round(loaded * 100)} % descargado`
                      : "Conectando…"}
                  </p>
                </div>
              </div>
            ) : null}
            {failed ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
                <IconVideoOff size={40} className="text-danger" />
                <p>Este navegador no pudo reproducir el video.</p>
                <p className="text-sm text-soft-light">
                  Descárgalo y ábrelo con otro reproductor, o prueba en Chrome o
                  Safari.
                </p>
              </div>
            ) : null}
          </div>
        )}
      </ModalBody>

      <ModalFooter className="flex-wrap justify-end gap-2">
        {clip?.status === "done" ? (
          <Button
            as="a"
            href={clip.url}
            download
            target="_blank"
            variant="light"
            startContent={<IconDownload size={18} className="shrink-0" />}
          >
            Descargar
          </Button>
        ) : null}
        {clip && clip.status !== "none" && clip.can_request ? (
          <Button
            variant="flat"
            startContent={<IconRefresh size={18} className="shrink-0" />}
            isLoading={busy}
            onPress={() => ask(true)}
          >
            {clip.status === "pending" ? "Pedir de nuevo" : "Recalcular"}
          </Button>
        ) : null}
        <Button color="primary" variant="light" onPress={onClose}>
          Cerrar
        </Button>
      </ModalFooter>
    </>
  );
}
