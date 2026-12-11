"use client";

import { Button } from "@heroui/react";
import { IconDownload } from "@tabler/icons-react";
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void> };

/** Installs the app on the home screen. Shows only where the browser offers it and the app isn't installed yet. */
export default function InstallButton() {
  const [offer, setOffer] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const onOffer = (e: Event) => {
      e.preventDefault(); // keeps the event so our own button can use it
      setOffer(e as InstallEvent);
    };
    const onInstalled = () => setOffer(null);
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onOffer);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!offer) return null;
  return (
    <Button
      isIconOnly
      variant="flat"
      color="primary"
      radius="full"
      aria-label="Instalar la app"
      title="Instalar la app en el teléfono"
      onPress={() => offer.prompt().then(() => setOffer(null))}
    >
      <IconDownload size={20} />
    </Button>
  );
}
