import { NextResponse } from "next/server";
import { z } from "zod";
import { runVoiceTool } from "@/lib/assistant-voice";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z.object({ name: z.string().max(40), args: z.record(z.unknown()) });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST {name, args} — one tool the voice agent asked for (same as the chat's: changes are only proposed).
export async function POST(request: Request) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Consulta inválida", 400);
  try {
    return NextResponse.json({ success: true, ...(await runVoiceTool(parsed.data.name, parsed.data.args)) });
  } catch (error) {
    console.error("Voice lookup failed", error);
    return fail("La consulta falló", 502);
  }
}
