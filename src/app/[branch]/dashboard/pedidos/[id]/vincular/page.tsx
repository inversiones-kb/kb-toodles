"use client";

import { useInvoicePages } from "@/components/orders/InvoicePhotos";
import InvoiceWizard from "@/components/orders/InvoiceWizard";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { Button, Spinner } from "@heroui/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** The order's rows of one store (the one in the address), one at a time. Its address can be sent to another admin. */
export default function LinkPage() {
  const { id, branch } = useParams<{ id: string; branch: BusinessBranch }>();
  const router = useRouter();
  const order = useOrderStore((s) => s.order);
  const loadError = useOrderStore((s) => s.loadError);
  const save = useOrderStore((s) => s.save);
  const pages = useInvoicePages(id, branch);
  const [photos, setPhotos] = useState<Record<string, Partial<Record<BusinessBranch, string>>>>({});

  useEffect(() => {
    useOrderStore.getState().open(id);
    authFetch(`/api/orders/${id}/photos`)
      .then((r) => r.json())
      .then((d) => d.success && setPhotos(d.photos))
      // Only a help to recognize the product.
      .catch(() => {});
    return () => {
      useOrderStore.getState().flush();
    };
  }, [id]);

  const back = `/${branch}/dashboard/pedidos/${id}`;
  if (order?.id !== id)
    return loadError ? (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-soft-light">No se pudo abrir el pedido.</p>
        <Button as={Link} href={`/${branch}/dashboard/pedidos`} variant="flat">
          Ir a Pedidos
        </Button>
      </div>
    ) : (
      <Spinner color="default" className="h-full w-full" />
    );
  return (
    <div className="flex h-full flex-col gap-2">
      {save === "error" && <p className="shrink-0 rounded-xl bg-danger/15 p-2 text-center text-sm text-danger">No se está guardando. Revisa el internet.</p>}
      <div className="min-h-0 flex-1">
        <InvoiceWizard order={order} branch={branch} pages={pages} photos={photos} onClose={() => router.push(back)} />
      </div>
    </div>
  );
}
