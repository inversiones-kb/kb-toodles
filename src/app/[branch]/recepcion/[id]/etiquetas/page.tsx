"use client";

import { Stepper } from "@/components/orders/OrderLabels";
import Photo from "@/components/reception/Photo";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { BusinessBranch } from "@/types/businessBranch.types";
import { cleanName } from "@/utils/orders.utils";
import { Button, Modal, ModalContent, Spinner } from "@heroui/react";
import { IconCheck, IconChevronLeft, IconPrinter, IconRosetteDiscountCheckFilled } from "@tabler/icons-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type Item = { code: string; name: string; qty: number; printed: boolean; photo_url?: string };
/** The sheet of one product: asking how it came out, or how many to print again. */
type Check = { item: Item; again: boolean; count: number };

/** Product by product of a reviewed order: print its labels, say they came out well, stick them. */
export default function StickLabelsPage() {
  const { branch, id } = useParams() as { branch: BusinessBranch; id: string };
  const router = useRouter();
  const list = `/${branch}/recepcion`;
  const [data, setData] = useState<{ supplier: string; items: Item[]; missing: string[] }>();
  const [check, setCheck] = useState<Check>();
  const [printing, setPrinting] = useState("");
  const [zoom, setZoom] = useState<Item>();
  const [step, setStep] = useState<"confirm" | "done">();
  const [sending, setSending] = useState(false);

  const call = (action: "labels" | "print" | "printed" | "stuck", extra?: { code: string; count?: number }) =>
    fetch(`/api/reception/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch, doc_number: sessionStorage.getItem("reception_doc"), action, ...extra }) })
      .then((r) => r.json())
      .catch(() => null);

  useEffect(() => {
    if (!sessionStorage.getItem("reception_doc")) return router.replace(list);
    call("labels").then((d) => {
      if (d?.success) return setData(d);
      toast.error(d?.message ?? "No se pudo abrir el pedido");
      router.replace(list);
    });
  }, []);

  const print = async (item: Item, count: number) => {
    setPrinting(item.code);
    const d = await call("print", { code: item.code, count });
    setPrinting("");
    if (d?.success) return setCheck({ item, again: false, count: item.qty });
    toast.error(d?.message ?? "No se pudo imprimir. Intenta de nuevo.");
  };

  // Marked only on their word: the app cannot see the paper.
  const good = async (item: Item) => {
    setSending(true);
    const d = await call("printed", { code: item.code });
    setSending(false);
    if (!d?.success) return toast.error(d?.message ?? "No se pudo guardar. Intenta de nuevo.");
    setData((all) => all && { ...all, items: all.items.map((i) => (i.code === item.code ? { ...i, printed: true } : i)) });
    setCheck(undefined);
  };

  // It takes the order off the list, so it is asked first.
  const done = async () => {
    setSending(true);
    const d = await call("stuck");
    setSending(false);
    if (d?.success) return setStep("done");
    toast.error(d?.message ?? "No se pudo avisar. Intenta de nuevo.");
  };

  if (!data) return <div className="flex min-h-[calc(100dvh-1.5rem)] items-center justify-center"><Spinner size="lg" color="default" /></div>;

  const left = data.items.filter((i) => !i.printed).length;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 pb-28">
      <header className="sticky top-0 z-10 -mx-3 -mt-3 flex items-center gap-2 border-b border-light/10 bg-background/95 px-3 py-3 backdrop-blur">
        <Button as={Link} href={list} isIconOnly variant="flat" aria-label="Volver">
          <IconChevronLeft size={20} />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold">Etiquetas</h1>
          <p className="truncate text-xs text-soft-light">{data.supplier || "Sin proveedor"} · {data.items.length} {data.items.length === 1 ? "producto" : "productos"}</p>
        </div>
      </header>
      {!!data.missing.length && <p className="rounded-xl bg-warning/10 p-3 text-sm text-warning">Avisa a la admin, sin código: {data.missing.join(", ")}</p>}
      <ul className="flex flex-col gap-3">
        {data.items.map((i) => (
          <li key={i.code} className={`flex flex-col gap-2 rounded-3xl p-3 ${i.printed ? "bg-success/10" : "bg-layer-3"}`}>
            <button type="button" onClick={() => setZoom(i)} className="flex w-full items-center gap-3 text-left">
              <div className="size-28 shrink-0 overflow-hidden rounded-xl bg-light/10">{i.photo_url && <Photo src={i.photo_url} alt="" className="size-28" />}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{cleanName(i.name)}</p>
                <p className="pt-1 font-mono text-lg tracking-wide">{i.code}</p>
                <p className="pt-1 text-sm text-soft-light">
                  <span className="text-2xl font-semibold text-light">{i.qty}</span> etiquetas
                </p>
              </div>
            </button>
            {i.printed ? (
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-sm font-semibold text-success">
                  <IconCheck size={18} /> Impresas
                </span>
                <Button variant="flat" isDisabled={!!printing} onPress={() => setCheck({ item: i, again: true, count: i.qty })}>
                  Imprimir otra vez
                </Button>
              </div>
            ) : (
              <Button size="lg" className={`h-14 w-full text-base ${MAIN_BUTTON}`} startContent={<IconPrinter size={20} />} isLoading={printing === i.code} isDisabled={!!printing} onPress={() => print(i, i.qty)}>
                Imprimir {i.qty}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="fixed inset-x-0 bottom-0 border-t border-light/10 bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button size="lg" className={`mx-auto flex h-14 w-full max-w-xl text-base ${MAIN_BUTTON}`} isDisabled={!!left || !!data.missing.length} onPress={() => setStep("confirm")}>
          {left ? `Faltan ${left} por imprimir` : "Ya las pegué"}
        </Button>
      </div>
      {/* One sheet: it asks, then says it is done. Once done, closing it any way goes back to the list. */}
      <Modal isOpen={!!step} onClose={() => (step === "done" ? router.replace(list) : !sending && setStep(undefined))} {...SHEET}>
        <ModalContent className="items-center gap-2 p-4 pt-6 text-center">
          {step === "done" ? (
            <>
              <IconRosetteDiscountCheckFilled size={96} className="text-success" />
              <h2 className="text-2xl">Etiquetas pegadas</h2>
              <p className="max-w-xs text-sm text-soft-light">Listo, este pedido quedó etiquetado.</p>
              <Button size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`} onPress={() => router.replace(list)}>Volver a los pedidos</Button>
            </>
          ) : (
            <>
              <h2 className="px-8 text-xl">¿Pegaste todas las etiquetas?</h2>
              <p className="text-sm text-soft-light">El pedido sale de tu lista.</p>
              <Button size="lg" className={`mt-4 h-14 w-full text-base ${MAIN_BUTTON}`} isLoading={sending} onPress={done}>Sí, ya las pegué</Button>
              <Button size="lg" variant="flat" className="h-14 w-full text-base" isDisabled={sending} onPress={() => setStep(undefined)}>Todavía no</Button>
            </>
          )}
        </ModalContent>
      </Modal>
      <Modal isOpen={!!check} onClose={() => !sending && !printing && setCheck(undefined)} {...SHEET}>
        <ModalContent className="items-center gap-3 p-4 pt-6 text-center">
          {check && (
            <>
              <h2 className="px-8 text-xl">{check.again ? "¿Cuántas faltan?" : "¿Salieron bien?"}</h2>
              <p className="text-sm text-soft-light">{cleanName(check.item.name)}</p>
              {check.again ? (
                <>
                  <Stepper value={check.count} onChange={(count) => setCheck({ ...check, count: Math.min(check.item.qty, count) })} />
                  <Button size="lg" className={`mt-2 h-14 w-full text-base ${MAIN_BUTTON}`} isDisabled={!check.count} isLoading={!!printing} onPress={() => print(check.item, check.count)}>
                    Imprimir {check.count}
                  </Button>
                </>
              ) : (
                <>
                  <Button size="lg" className={`mt-2 h-14 w-full text-base ${MAIN_BUTTON}`} isLoading={sending} onPress={() => good(check.item)}>
                    Sí, salieron bien
                  </Button>
                  <Button size="lg" variant="flat" className="h-14 w-full text-base" isDisabled={sending} onPress={() => setCheck({ ...check, again: true })}>
                    No, faltaron
                  </Button>
                </>
              )}
            </>
          )}
        </ModalContent>
      </Modal>
      {/* What she matches by, biggest first: the picture, then the code on the label and how many to stick. */}
      <Modal isOpen={!!zoom} onClose={() => setZoom(undefined)} {...SHEET}>
        <ModalContent className="max-h-[92dvh] gap-3 overflow-y-auto p-3 pt-14">
          {zoom && (
            <>
              <div className="overflow-hidden rounded-[1.25rem] bg-light/10">
                {zoom.photo_url ? <Photo src={zoom.photo_url} alt={zoom.name} className="aspect-[4/5] max-h-[55dvh] w-full" /> : <p className="py-16 text-center text-sm text-soft-light">Sin foto</p>}
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <div className="rounded-[1.25rem] bg-light/5 px-4 py-3">
                  <p className="text-xs text-soft-light">Código de la etiqueta</p>
                  <p className="font-mono text-3xl font-semibold tracking-wide">{zoom.code}</p>
                </div>
                <div className="rounded-[1.25rem] bg-light/10 px-4 py-3 text-center">
                  <p className="text-xs text-soft-light">Pegar</p>
                  <p className="text-3xl font-semibold">{zoom.qty}</p>
                </div>
              </div>
              <p className="px-2 pb-1 text-center text-base">{cleanName(zoom.name)}</p>
            </>
          )}
        </ModalContent>
      </Modal>
    </main>
  );
}
