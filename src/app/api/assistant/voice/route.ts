import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { voiceDates, voiceSession, voiceToolNames } from "@/lib/assistant-voice";
import { adminUidOf } from "@/lib/require-admin";
import { caracasDay } from "@/utils/checkout.utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cost ceiling: connections per day (waking a paused call is one). Each also sleeps by itself (see VoiceCall). */
const DAILY_LIMIT = 150;
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const today = () => adminDb!.collection("assistant_usage").doc(caracasDay(new Date()));

// POST — a token to open one voice call (admins only), with what the call needs to be told.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  if (!process.env.ELEVENLABS_API_KEY) return fail("La voz aún no está configurada (falta la llave del proveedor).", 503);
  if (((await today().get()).data()?.calls ?? 0) >= DAILY_LIMIT) return fail("Se alcanzó el límite de conversaciones de hoy.", 429);
  try {
    const key = await voiceSession();
    if (!key) return fail("La voz aún no está configurada.", 503);
    await today().set({ calls: FieldValue.increment(1) }, { merge: true });
    return NextResponse.json({ success: true, key, dates: voiceDates(), tools: voiceToolNames() });
  } catch (error) {
    console.error(error);
    return fail("No pude iniciar la conversación. Intenta de nuevo.", 502);
  }
}

const usage = z.object({ voice_seconds: z.number().int().min(0).max(3600) });

// PUT — how long a call was, to know what it really costs.
export async function PUT(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = usage.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  await today().set({ voice_seconds: FieldValue.increment(parsed.data.voice_seconds) }, { merge: true });
  return NextResponse.json({ success: true });
}
