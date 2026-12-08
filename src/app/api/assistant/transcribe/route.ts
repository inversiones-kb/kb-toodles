import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { transcribe, transcriberReady } from "@/lib/transcribe";
import { caracasDay } from "@/utils/checkout.utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cost ceilings: voice notes per day and bytes each (a 30 s note is far below). */
const DAILY_LIMIT = 100;
const MAX_BYTES = 2 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/wav": "wav" };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST (form field `audio`) — what was said, as text. The audio is not stored.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  if (!transcriberReady()) return fail("El micrófono aún no está configurado (falta la llave del proveedor).", 503);
  const audio = (await request.formData().catch(() => null))?.get("audio");
  const extension = audio instanceof Blob ? EXTENSIONS[audio.type.split(";")[0]] : undefined;
  if (!(audio instanceof Blob) || !extension || !audio.size || audio.size > MAX_BYTES) return fail("Audio inválido", 400);

  const usage = adminDb.collection("assistant_usage").doc(caracasDay(new Date()));
  if (((await usage.get()).data()?.voice_notes ?? 0) >= DAILY_LIMIT) return fail("Se alcanzó el límite de notas de voz de hoy.", 429);
  await usage.set({ voice_notes: FieldValue.increment(1) }, { merge: true });

  try {
    return NextResponse.json({ success: true, text: await transcribe(audio, `pregunta.${extension}`) });
  } catch (error) {
    console.error(error);
    return fail("No pude entender el audio. Intenta de nuevo.", 502);
  }
}
