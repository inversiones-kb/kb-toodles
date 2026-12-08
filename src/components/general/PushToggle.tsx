"use client";

import { authFetch } from "@/lib/auth-fetch";
import { Button } from "@heroui/react";
import { IconBell, IconBellOff } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Turns the morning notification on or off for this device. Hidden where the browser can't do push. */
export default function PushToggle() {
  const [state, setState] = useState<"hidden" | "off" | "on" | "busy">("hidden");

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    navigator.serviceWorker
      .getRegistration("/sw.js")
      .then(async (r) => {
        const sub = await r?.pushManager.getSubscription();
        setState(sub ? "on" : "off");
        if (!sub) return;
        // Keeps an already subscribed device current: newest service worker and its keys saved.
        await r!.update();
        await authFetch("/api/push", { method: "PUT", body: JSON.stringify(sub.toJSON()) });
      })
      .catch(() => setState((s) => (s === "hidden" ? "off" : s)));
  }, []);

  const toggle = async () => {
    const was = state;
    setState("busy");
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription();
      if (was === "on" && current) {
        await authFetch("/api/push", { method: "DELETE", body: JSON.stringify({ endpoint: current.endpoint }) });
        await current.unsubscribe();
        return setState("off");
      }
      const { key } = await authFetch("/api/push").then((r) => r.json());
      if (!key) throw new Error("Falta configurar las llaves de avisos en el servidor");
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const res = await authFetch("/api/push", { method: "PUT", body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error("No se pudo guardar este dispositivo");
      setState("on");
      toast.success("Listo: este dispositivo recibirá el aviso de la mañana");
    } catch (e) {
      setState(was);
      const blocked = typeof Notification !== "undefined" && Notification.permission === "denied";
      toast.error(blocked ? "El navegador tiene los avisos bloqueados para esta página" : e instanceof Error ? e.message : "No se pudo activar");
    }
  };

  if (state === "hidden") return null;
  return (
    <Button isIconOnly variant="light" radius="full" isLoading={state === "busy"} onPress={toggle} aria-label={state === "on" ? "Quitar avisos" : "Activar avisos"} title={state === "on" ? "Quitar avisos" : "Activar avisos"}>
      {state === "on" ? <IconBell size={20} className="text-primary" /> : <IconBellOff size={20} />}
    </Button>
  );
}
