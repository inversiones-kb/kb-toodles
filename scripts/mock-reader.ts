// A pretend fingerprint reader with the same contract as the tablet app (src/lib/reader.ts, estacion-android/): lets the attendance page be
// developed and tested with no hardware. Run it and open http://127.0.0.1:8099 for the panel that "places fingers":
//   npx tsx scripts/mock-reader.ts [port]
// Like the real reader, a finger is only taken if someone is waiting for it (a request in progress); otherwise it is dropped.
import http from "node:http";

export type MockMode = "ok" | "unplugged";
type Waiter = (who: string) => void;

const ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PANEL = `<!doctype html><meta charset="utf-8"><title>Lector simulado</title>
<body style="font:16px system-ui;max-width:420px;margin:24px auto;display:grid;gap:10px">
<h2>Lector simulado</h2><p id="s">…</p>
<button onclick="f('juan')">Dedo de Juan</button><button onclick="f('maria')">Dedo de María</button><button onclick="f('desconocido')">Dedo desconocido</button>
<hr><button onclick="m('ok')">Lector conectado</button><button onclick="m('unplugged')">Lector desconectado</button>
<script>
const p=(u,b)=>fetch(u,{method:'POST',body:JSON.stringify(b)});
const f=who=>p('/_mock/finger',{who}).then(r=>r.json()).then(r=>document.title=r.taken?'dedo tomado':'nadie esperaba el dedo');
const m=mode=>p('/_mock/mode',{mode});
setInterval(()=>fetch('/_mock/state').then(r=>r.json()).then(s=>document.getElementById('s').textContent='modo: '+s.mode+' · esperando un dedo: '+s.waiting),700);
</script>`;

export function startMock({ port = 8099, waitMs = 9000 }: { port?: number; waitMs?: number } = {}) {
  const state = { mode: "ok" as MockMode, waiters: new Set<Waiter>() };

  /** Waits for a finger to be "placed"; null if nobody does in time. */
  const finger = (ms: number) =>
    new Promise<string | null>((resolve) => {
      const w: Waiter = (who) => (clearTimeout(timer), state.waiters.delete(w), resolve(who));
      const timer = setTimeout(() => (state.waiters.delete(w), resolve(null)), ms);
      state.waiters.add(w);
    });

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin ?? "";
    if (ORIGIN.test(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "content-type");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      res.setHeader("Vary", "Origin");
    }
    const send = (status: number, body: object) => (res.writeHead(status, { "content-type": "application/json" }), res.end(JSON.stringify(body)));
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString() || "{}";
    const body = (() => {
      try {
        return JSON.parse(raw);
      } catch {
        return {};
      }
    })();
    const url = (req.url ?? "/").split("?")[0];

    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PANEL);
    if (url === "/_mock/state") return send(200, { mode: state.mode, waiting: state.waiters.size });
    if (url === "/_mock/mode") return (state.mode = body.mode === "unplugged" ? "unplugged" : "ok"), send(200, { mode: state.mode });
    if (url === "/_mock/finger") {
      const taken = state.waiters.size > 0 && state.mode === "ok";
      if (taken) [...state.waiters].forEach((w) => w(String(body.who ?? "desconocido")));
      return send(200, { taken });
    }

    // The contract
    if (url === "/health") return send(200, { ok: state.mode === "ok" });
    if (state.mode !== "ok") return send(503, { error: "no reader" });
    if (url === "/enroll") {
      const who = await finger(waitMs);
      return who ? send(200, { template: `mock:${who}` }) : send(408, { error: "timeout" });
    }
    if (url === "/identify") {
      const candidates: { id: string; templates: string[] }[] = Array.isArray(body.candidates) ? body.candidates : [];
      const who = await finger(waitMs);
      if (!who) return send(200, { id: null, reason: "timeout" });
      const hit = candidates.find((c) => c.templates.includes(`mock:${who}`));
      return send(200, hit ? { id: hit.id } : { id: null, reason: "nomatch" });
    }
    if (url === "/match") {
      const candidates: { id: string; templates: string[] }[] = Array.isArray(body.candidates) ? body.candidates : [];
      return send(200, { id: candidates.find((c) => c.templates.includes(body.template))?.id ?? null });
    }
    return send(404, { error: "not found" });
  });

  return new Promise<{ state: typeof state; close: () => Promise<void> }>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ state, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) }));
  });
}

if (process.argv[1]?.endsWith("mock-reader.ts")) {
  const port = Number(process.argv[2]) || 8099;
  startMock({ port }).then(() => console.log(`Lector simulado en http://127.0.0.1:${port}  (panel en esa dirección)`));
}
