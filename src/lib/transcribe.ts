import { STORE_WORDS } from "@/utils/speech";

// Speech to text for a short voice question. The provider is behind this one function.

export const transcriberReady = () => !!process.env.OPENAI_API_KEY;

export async function transcribe(audio: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.set("model", "gpt-transcribe");
  form.set("file", audio, filename);
  form.append("languages[]", "es");
  form.set("prompt", "Pregunta corta de la dueña de dos tiendas de papelería y variedades sobre cajas, inventario o pedidos.");
  for (const word of STORE_WORDS) form.append("keywords[]", word);
  // Normally under 2 s, but a call now and then hangs: give up early and try once more.
  const call = () =>
    fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
  const res = await call().catch(call);
  if (!res.ok) throw new Error(`Transcription failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return String((await res.json()).text ?? "").trim();
}
