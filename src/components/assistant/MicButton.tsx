"use client";

import { authFetch } from "@/lib/auth-fetch";
import { Button } from "@heroui/react";
import { IconMicrophone, IconPlayerStopFilled } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const MAX_SECONDS = 30;

/** Tap, talk, tap: what was said is handed to `onText` to be checked before sending. */
export default function MicButton({ onText, isDisabled }: { onText: (text: string) => void; isDisabled?: boolean }) {
  const [state, setState] = useState<"idle" | "recording" | "reading">("idle");
  const recorder = useRef<MediaRecorder | null>(null);

  // Leaving the screen releases the microphone without sending anything.
  useEffect(
    () => () => {
      const r = recorder.current;
      if (!r) return;
      r.onstop = null;
      r.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  const send = async (blob: Blob) => {
    setState("reading");
    try {
      const form = new FormData();
      form.set("audio", blob);
      const res = await authFetch("/api/assistant/transcribe", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!data?.success) throw new Error(data?.message ?? "No pude entender el audio.");
      if (data.text) onText(data.text);
      else toast.error("No se escuchó nada. Intenta de nuevo.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error de red");
    }
    setState("idle");
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const limit = setTimeout(() => r.state === "recording" && r.stop(), MAX_SECONDS * 1000);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => {
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        send(new Blob(parts, { type: r.mimeType }));
      };
      r.start();
      recorder.current = r;
      setState("recording");
    } catch {
      toast.error("No se pudo usar el micrófono: revisa el permiso del navegador.");
    }
  };

  const recording = state === "recording";
  return (
    <Button
      isIconOnly
      radius="full"
      variant={recording ? "solid" : "light"}
      color={recording ? "danger" : "default"}
      className={recording ? "animate-pulse" : undefined}
      aria-label={recording ? "Terminar de hablar" : "Hablar"}
      isLoading={state === "reading"}
      isDisabled={isDisabled && !recording}
      onPress={() => (recording ? recorder.current?.stop() : start())}
    >
      {recording ? <IconPlayerStopFilled size={18} /> : <IconMicrophone size={20} />}
    </Button>
  );
}
