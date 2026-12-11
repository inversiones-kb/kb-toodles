import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { askAssistant, assistantReady } from "@/lib/assistant";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { AssistantEvent } from "@/utils/assistant";
import { caracasDay } from "@/utils/checkout.utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A ceiling on cost: questions per day. */
const DAILY_LIMIT = 120;

const body = z.object({
  branch: z.enum(BUSINESS_BRANCHES),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(2000) }))
    .min(1)
    .max(12)
    .refine((m) => m[m.length - 1].role === "user", "Falta la pregunta"),
});
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST { branch, messages } — one answer of the assistant, streamed as AssistantEvent lines (admins only, read-only tools).
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Pregunta inválida", 400);
  if (!assistantReady()) return fail("El asistente aún no está configurado (falta la llave del proveedor).", 503);

  const usage = adminDb.collection("assistant_usage").doc(caracasDay(new Date()));
  if (((await usage.get()).data()?.questions ?? 0) >= DAILY_LIMIT) return fail("Se alcanzó el límite de preguntas de hoy.", 429);
  await usage.set({ questions: FieldValue.increment(1) }, { merge: true });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // A closed screen must not break the lookup half way.
      const send = (event: AssistantEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {}
      };
      try {
        const answer = await askAssistant(parsed.data.branch, parsed.data.messages, undefined, send);
        send({ type: "done", text: answer.text });
        // Tokens per day, to know what it really costs.
        await usage
          .set({ input_tokens: FieldValue.increment(answer.usage.inputTokens ?? 0), output_tokens: FieldValue.increment(answer.usage.outputTokens ?? 0) }, { merge: true })
          .catch(() => {});
      } catch (error) {
        console.error("Assistant failed", error);
        send({ type: "error", message: "No pude responder ahora. Intenta de nuevo en un momento." });
      }
      try {
        controller.close();
      } catch {}
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
