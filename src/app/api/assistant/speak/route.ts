import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { OutOfCredits, speak, speakerReady } from "@/lib/speak";
import { caracasDay } from "@/utils/checkout.utils";
import { speakable } from "@/utils/speech";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cost ceiling: ElevenLabs bills per character (at most 0.5 credits each), so cap number and length. */
const DAILY_LIMIT = 20;
const body = z.object({ text: z.string().trim().min(1).max(700) });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST {text} — the answer read aloud, as audio/mpeg. Nothing is stored.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  if (!speakerReady()) return fail("La voz aún no está configurada (falta la llave del proveedor).", 503);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Texto inválido", 400);

  const usage = adminDb.collection("assistant_usage").doc(caracasDay(new Date()));
  if (((await usage.get()).data()?.spoken ?? 0) >= DAILY_LIMIT) return fail("Se alcanzó el límite de audios de hoy.", 429);
  await usage.set({ spoken: FieldValue.increment(1) }, { merge: true });

  try {
    const audio = await speak(speakable(parsed.data.text));
    return new Response(audio, { headers: { "content-type": "audio/mpeg" } });
  } catch (error) {
    console.error(error);
    if (error instanceof OutOfCredits) return fail("Se acabaron los créditos de voz de este mes.", 429);
    return fail("No pude generar el audio. Intenta de nuevo.", 502);
  }
}
