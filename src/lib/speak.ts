// Text to speech with the same voice on every device (ElevenLabs, a plain reader).

const MODEL = "eleven_v4_turbo";
const VOICE = "zl1Ut8dvwcVSuQSB9XkG"; // "Ninoska", Latin American Spanish

export const speakerReady = () => !!process.env.ELEVENLABS_API_KEY;

/** The month's credits ran out (or the key's own limit was reached). */
export class OutOfCredits extends Error {}

// ponytail: waits for the full audio (1-4 s); use the /stream endpoint if that feels slow.
export async function speak(text: string): Promise<ArrayBuffer> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ text, model_id: MODEL, language_code: "es" }),
    signal: AbortSignal.timeout(40_000),
  });
  if (res.ok) return res.arrayBuffer();
  const detail = (await res.text()).slice(0, 300);
  if (/quota_exceeded|insufficient_credits/.test(detail)) throw new OutOfCredits(detail);
  throw new Error(`Speech failed: ${res.status} ${detail}`);
}
