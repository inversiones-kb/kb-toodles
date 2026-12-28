"use client";

import { Spinner } from "@heroui/react";
import { IconPhotoOff } from "@tabler/icons-react";
import { useState } from "react";

/** A sample photo that shows a spinner until it has loaded. `className` gives it its size. */
export default function Photo({ src, alt = "", className = "", fit = "object-cover" }: { src: string; alt?: string; className?: string; fit?: string }) {
  // Remembering which src loaded, so a replaced photo shows the spinner again.
  const [done, setDone] = useState<{ src: string; ok: boolean }>();
  const state = done?.src === src ? done : undefined;
  return (
    <span className={`relative flex items-center justify-center overflow-hidden bg-light/5 ${className}`}>
      {!state && <Spinner size="sm" color="default" />}
      {state?.ok === false && <IconPhotoOff size={20} className="text-soft-light" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} onLoad={() => setDone({ src, ok: true })} onError={() => setDone({ src, ok: false })} className={`absolute inset-0 size-full ${fit} ${state?.ok ? "" : "opacity-0"}`} />
    </span>
  );
}
