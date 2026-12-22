"use client";

import { Button } from "@heroui/react";
import { useState } from "react";
import { FingerPad } from "@/components/attendance/FingerPad";
import type { Candidate } from "@/utils/finger-flow";

const PEOPLE: Candidate[] = [
  { id: "juan", templates: ["mock:juan"] },
  { id: "maria", templates: ["mock:maria"] },
];
const SCENES = { normal: "Con huellas", sin_huellas: "Tienda sin huellas", sin_servidor: "Servidor caído" } as const;

export function LectorPreview() {
  const [scene, setScene] = useState<keyof typeof SCENES>("normal");
  const [log, setLog] = useState<string[]>([]);
  const [run, setRun] = useState(0);

  const loadTemplates = async () => (scene === "normal" ? PEOPLE : scene === "sin_huellas" ? [] : null);
  const onFound = async (id: string) => {
    setLog((l) => [`${new Date().toLocaleTimeString()}  reconocido: ${id}`, ...l]);
    setRun((n) => n + 1); // the real post would go to the menu; here the pad starts again
    return true;
  };

  return (
    <div className="dark min-h-dvh bg-background p-6 text-light">
      <main className="mx-auto flex max-w-md flex-col gap-4">
        <h1 className="text-2xl font-medium">Lector: vista de prueba</h1>
        <p className="text-sm text-soft-light">
          Arranca el lector simulado: <code>npx tsx scripts/mock-reader.ts</code> y abre <code>http://127.0.0.1:8099</code> para poner dedos. Sin él, verás «no conectado».
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SCENES) as (keyof typeof SCENES)[]).map((k) => (
            <Button key={k} size="sm" color={scene === k ? "primary" : "default"} variant={scene === k ? "solid" : "flat"} onPress={() => (setScene(k), setRun((n) => n + 1))}>
              {SCENES[k]}
            </Button>
          ))}
        </div>
        <FingerPad key={run} active loadTemplates={loadTemplates} onFound={onFound} />
        <pre className="min-h-24 rounded-2xl bg-layer-2 p-3 text-sm">{log.join("\n") || "Aún nada reconocido."}</pre>
      </main>
    </div>
  );
}
