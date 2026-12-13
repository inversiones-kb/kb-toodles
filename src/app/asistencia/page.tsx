"use client";

import { useAuthStore } from "@/app/context/AuthProvider";
import { Spinner } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// /asistencia on its own: sends the computer to its store's post (/asistencia/la-fria), from its key or from who is signed in.
export default function AttendanceEntry() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isLoading = useAuthStore((s) => s.isLoading);
  useEffect(() => {
    const fromKey = localStorage.getItem("kiosk_key")?.split(":")[0];
    if (fromKey) return router.replace(`/asistencia/${fromKey}`);
    if (isLoading) return;
    if (user?.role === "ADMIN") router.replace("/asistencia/la-fria");
    else if (user?.branch) router.replace(`/asistencia/${user.branch}`);
  }, [user, isLoading, router]);
  const lost = !isLoading && !user && !localStorage.getItem("kiosk_key");
  return (
    <main className="dark flex min-h-dvh items-center justify-center bg-background p-6 text-center text-light">
      {lost ? <p className="max-w-md text-lg">Este computador no está autorizado como puesto de jornada. Abre la dirección de tu tienda, por ejemplo /asistencia/la-fria, o entra con tu usuario.</p> : <Spinner />}
    </main>
  );
}
