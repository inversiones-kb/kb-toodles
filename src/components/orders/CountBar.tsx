"use client";

import CountListModal from "./CountListModal";
import { useCountDraft } from "@/store/countDraftStore";
import { BusinessBranch } from "@/types/businessBranch.types";
import { Button } from "@heroui/react";
import { IconLink } from "@tabler/icons-react";
import { useEffect, useState } from "react";

const EVERY_MS = 10_000;

/** Strip under the order bar: the shared "pedir por enlace" list and the way to its link. */
export default function CountBar({ branch }: { branch: BusinessBranch }) {
  const count = useCountDraft((s) => Object.keys(s.items).length);
  const [open, setOpen] = useState(false);

  // Picks up what someone else added, while the screen is being looked at.
  useEffect(() => {
    const load = () => document.visibilityState === "visible" && useCountDraft.getState().load();
    useCountDraft.getState().load();
    const every = setInterval(load, EVERY_MS);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(every);
      window.removeEventListener("focus", load);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-1.5 text-xs">
      <IconLink size={18} className="shrink-0 text-primary" />
      <p className="min-w-0 flex-1 truncate">
        {count ? (
          <>
            Lista por enlace · <b>{count}</b> {count === 1 ? "producto" : "productos"}
          </>
        ) : (
          <span className="text-soft-light">Toca «Lista» en los productos que quieras preguntar por enlace</span>
        )}
      </p>
      {count > 0 && (
        <Button size="sm" variant="flat" color="primary" className="shrink-0" onPress={() => setOpen(true)}>
          Revisar y crear enlace
        </Button>
      )}
      {open && <CountListModal onClose={() => setOpen(false)} branch={branch} />}
    </div>
  );
}
