// Creates (or updates) the ElevenLabs agent of the live voice, with the spoken rules and lookups of lib/assistant-voice.
// Run again after changing them: npx tsx --env-file=.env.local scripts/voice-elevenlabs-agent.ts
// Needs ELEVENLABS_API_KEY with "ElevenAgents: write" permission. The ids are kept in Firestore.

import { adminDb } from "../src/config/firebase-admin";
import { ELEVEN_DOC, supplierNames, voiceRules, voiceTools } from "../src/lib/assistant-voice";
import { STORE_WORDS, VOICE_GREETING } from "../src/utils/speech";

const api = async (method: string, path: string, body: object) => {
  const res = await fetch(`https://api.elevenlabs.io/v1/convai/${path}`, {
    method,
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 600)}`);
  return JSON.parse(text);
};

type Schema = { type?: string; description?: string; enum?: string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]; anyOf?: Schema[] };

/** Their schema is a small one: every value needs a type and a description, nothing else, lists and objects included. */
const clean = (name: string, p: Schema): object => {
  const s = p.anyOf?.find((x) => x.type !== "null") ?? p;
  const type = s.type ?? "string";
  const description = p.description ?? s.description ?? name;
  if (type === "object") return { type, description, properties: Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, clean(k, v)])), required: s.required ?? [] };
  if (type === "array") return { type, description, items: clean(name, s.items ?? {}) };
  return { type, description, ...(s.enum && { enum: s.enum }) };
};

(async () => {
  const saved = (await adminDb!.doc(ELEVEN_DOC).get()).data() ?? {};
  const toolIds: Record<string, string> = saved.tool_ids ?? {};
  for (const { name, description, parameters } of await voiceTools()) {
    const tool_config = {
      type: "client",
      name,
      description,
      expects_response: true,
      response_timeout_secs: 40,
      // It says what it is about to look up: they are often not looking at the screen.
      force_pre_tool_speech: true,
      parameters: clean(name, { ...(parameters as Schema), type: "object" }),
    };
    if (toolIds[name]) await api("PATCH", `tools/${toolIds[name]}`, { tool_config });
    else {
      toolIds[name] = (await api("POST", "tools", { tool_config })).id;
      // Kept one by one: a failure half way must not leave tools to be created twice.
      await adminDb!.doc(ELEVEN_DOC).set({ tool_ids: toolIds }, { merge: true });
    }
    console.log("tool", name);
  }

  const agent = {
    name: "Toodles voz",
    conversation_config: {
      agent: {
        language: "es",
        first_message: VOICE_GREETING,
        prompt: { prompt: voiceRules("{{fechas}}", "{{conversacion}}"), llm: "claude-haiku-5-5", tool_ids: Object.values(toolIds), built_in_tools: { skip_turn: { type: "system", name: "skip_turn", params: { system_tool_type: "skip_turn" } } } },
        dynamic_variables: { dynamic_variable_placeholders: { fechas: "Hoy es 2027-01-01.", conversacion: "Nada todavía." } },
      },
      tts: { voice_id: "zOepHWEYefR7Eov6FUy1", model_id: "eleven_v4_turbo" },
      asr: { keywords: ["cajas", ...STORE_WORDS, ...(await supplierNames())].slice(0, 50) },
      // vad_score: the app keeps the call awake while she is talking. Silence is nearly free but speaking into it is
      // not: its turn comes after 30 s (the most they allow) and skip_turn lets it keep quiet.
      conversation: { max_duration_seconds: 600, client_events: ["audio", "interruption", "agent_response", "user_transcript", "agent_response_correction", "agent_tool_response", "vad_score"] },
      turn: { turn_timeout: 30 },
    },
    // Only our server can open a call, and no audio of hers is kept.
    platform_settings: { auth: { enable_auth: true }, privacy: { record_voice: false } },
  };
  if (saved.agent_id) await api("PATCH", `agents/${saved.agent_id}`, agent);
  else await adminDb!.doc(ELEVEN_DOC).set({ agent_id: (await api("POST", "agents/create", agent)).agent_id }, { merge: true });
  console.log("agent ready");
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
