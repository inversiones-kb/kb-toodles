"use client";

import { Button } from "@heroui/react";
import { IconCamera, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

/**
 * Full-screen camera inside the app: asks for the camera, shows what it sees and gives back a JPEG (a data URL) with one
 * tap. Sample photos are always 4:5 (at most 800 x 1000 px), whatever the phone's or webcam's shape: what she frames is kept. It closes at once so the caller can send the picture in the background.
 */
export default function CameraCapture({ onCapture, onClose }: { onCapture: (jpeg: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stream: MediaStream | undefined;
    let gone = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      .then((s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch(() => setError("No pudimos abrir la cámara. Permite el acceso a la cámara en tu navegador y vuelve a intentar."));
    if (!navigator.mediaDevices) setError("Este navegador no permite usar la cámara.");
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const shoot = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    // The biggest centred 4:5 cut of what the camera sees.
    const w = Math.min(v.videoWidth, v.videoHeight * 0.8);
    const h = w * 1.25;
    const width = Math.round(Math.min(w, 800));
    const canvas = Object.assign(document.createElement("canvas"), { width, height: Math.round(width * 1.25) });
    canvas.getContext("2d")!.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
    onCapture(canvas.toDataURL("image/jpeg", 0.7));
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="flex justify-end p-3">
        <Button isIconOnly variant="flat" aria-label="Cerrar la cámara" onPress={onClose}>
          <IconX size={22} />
        </Button>
      </div>
      {error ? (
        <p className="m-auto max-w-xs px-4 text-center text-sm">{error}</p>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          {/* Same 4:5 frame the capture keeps. */}
          <video ref={video} autoPlay playsInline muted className="aspect-[4/5] max-h-full w-full max-w-[min(100%,52dvh)] object-cover" />
        </div>
      )}
      {!error && (
        <div className="flex justify-center p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <button type="button" aria-label="Tomar la foto" onClick={shoot} className="flex size-20 items-center justify-center rounded-full border-4 border-white bg-white/20 active:bg-white/50">
            <IconCamera size={32} />
          </button>
        </div>
      )}
    </div>
  );
}
