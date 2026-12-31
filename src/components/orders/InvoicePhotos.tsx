"use client";

import { SHEET } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { ScannedPage } from "@/utils/invoice-match";
import { Button, Modal, ModalContent } from "@heroui/react";
import { IconFileText } from "@tabler/icons-react";
import { useEffect, useState } from "react";

/** The pages of the invoice already read for that store; undefined while asking, so their place is held. */
export function useInvoicePages(orderId: string, branch: BusinessBranch) {
  const [pages, setPages] = useState<ScannedPage[]>();
  useEffect(() => {
    authFetch(`/api/orders/${orderId}/invoice?branch=${branch}`)
      .then((r) => r.json())
      .then((r) => setPages(r.success ? r.done.filter((p: ScannedPage) => p.url) : []))
      // Only to compare with: the rows carry what was read.
      .catch(() => setPages([]));
  }, [orderId, branch]);
  return pages;
}

/** The paper itself, to read beside the rows; a tap opens it large over the page, a second one at its real size. */
export default function InvoicePhotos({ pages, className = "" }: { pages: ScannedPage[] | undefined; className?: string }) {
  const [open, setOpen] = useState<string>();
  const [real, setReal] = useState(false);
  return (
    <div className={`flex flex-col gap-2 overflow-auto ${className}`}>
      {!pages && <span className="block h-80 shrink-0 animate-pulse rounded-xl bg-light/5" />}
      {pages?.map((p, i) =>
        p.pdf ? (
          <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="block shrink-0 rounded-xl bg-light/10 p-4 text-center text-sm">
            Abrir el PDF, página {i + 1}
          </a>
        ) : (
          <button key={p.url} type="button" aria-label={`Ver en grande la página ${i + 1}`} className="block shrink-0 cursor-zoom-in" onClick={() => { setReal(false); setOpen(p.url!); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={`Factura, página ${i + 1}`} className="min-h-80 w-full rounded-xl bg-light/5 object-contain object-top" />
          </button>
        ),
      )}
      <Modal isOpen={!!open} onClose={() => setOpen(undefined)} placement="center" backdrop="blur" classNames={{ base: "m-3 w-auto max-w-none", closeButton: "end-3 top-3 z-10 bg-background/80 text-xl" }}>
        <ModalContent className="p-2">
          <div className="max-h-[88dvh] max-w-[calc(100vw-2.5rem)] overflow-auto rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={open} alt="Factura" onClick={() => setReal((v) => !v)} className={real ? "max-w-none cursor-zoom-out" : "max-h-[88dvh] max-w-[calc(100vw-2.5rem)] cursor-zoom-in object-contain"} />
          </div>
        </ModalContent>
      </Modal>
    </div>
  );
}

/** One page inside the sheet, already the photo itself: a tap zooms in right there (scroll to move), another goes back. */
function Page({ page, number }: { page: ScannedPage; number: number }) {
  const [zoom, setZoom] = useState(false);
  if (page.pdf)
    return (
      <a href={page.url} target="_blank" rel="noreferrer" className="block shrink-0 rounded-xl bg-light/10 p-4 text-center text-sm">
        Abrir el PDF, página {number}
      </a>
    );
  return (
    <div className="shrink-0 overflow-auto rounded-xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={page.url} alt={`Factura, página ${number}`} onClick={() => setZoom((v) => !v)} className={zoom ? "w-[250%] max-w-none cursor-zoom-out" : "w-full cursor-zoom-in"} />
    </div>
  );
}

/** For an order already sent: the paper of both stores behind the green button of the header. Nothing without one. */
export function InvoiceButton({ orderId }: { orderId: string }) {
  const fria = useInvoicePages(orderId, "la-fria");
  const colon = useInvoicePages(orderId, "colon");
  const [open, setOpen] = useState(false);
  const pages = [...(fria ?? []), ...(colon ?? [])];
  if (!pages.length) return null;
  return (
    <>
      <Button isIconOnly size="sm" variant="flat" color="success" aria-label="Ver la factura" onPress={() => setOpen(true)}>
        <IconFileText size={18} />
      </Button>
      <Modal isOpen={open} onClose={() => setOpen(false)} size="2xl" scrollBehavior="inside" {...SHEET}>
        <ModalContent className="max-h-[92dvh] gap-3 p-4">
          <p className="pr-8 text-base">Factura</p>
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            {pages.map((page, i) => (
              <Page key={page.url} page={page} number={i + 1} />
            ))}
          </div>
        </ModalContent>
      </Modal>
    </>
  );
}
