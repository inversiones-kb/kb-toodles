"use client";

import type { BusinessBranch } from "@/types/businessBranch.types";
import { Button } from "@heroui/react";
import { IconLink, IconShare } from "@tabler/icons-react";
import Link from "next/link";
import { toast } from "sonner";

/** The way into linking the rows one at a time, and its link to send to another admin. */
export default function LinkOneByOne({ orderId, branch, count }: { orderId: string; branch: BusinessBranch; count: number }) {
  const href = `/${branch}/dashboard/pedidos/${orderId}/vincular`;
  return (
    <div className="flex shrink-0 gap-2">
      <Button as={Link} href={href} variant="flat" className="h-12 flex-1" startContent={<IconLink size={18} />}>
        Vincular uno por uno ({count})
      </Button>
      <Button
        isIconOnly
        variant="flat"
        className="size-12"
        aria-label="Copiar enlace para otra persona"
        onPress={() =>
          navigator.clipboard
            .writeText(window.location.origin + href)
            .then(() => toast.success("Enlace copiado"))
            .catch(() => toast.error("No se pudo copiar"))
        }
      >
        <IconShare size={18} />
      </Button>
    </div>
  );
}
