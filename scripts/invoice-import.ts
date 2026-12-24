// Sube a la app las facturas leídas por invoice-extract.ts (resultados + foto). Uso:
//   npx tsx --env-file=.env.local scripts/invoice-import.ts [--dir=<carpeta>] [--force]
// No pisa lo que ya corrigió la admin: una factura que ya existe se salta (con --force se reemplaza).
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { adminDb } from "../src/config/firebase-admin";
import { INVOICES_COLLECTION, invoiceBucket } from "../src/lib/invoice-imports";

const DIR = process.argv.find((a) => a.startsWith("--dir="))?.slice(6) ?? join(process.env.HOME!, "Documents/inversiones-kb/dev/facturas-compra");
const FORCE = process.argv.includes("--force");

(async () => {
  const bucket = invoiceBucket();
  for (const f of readdirSync(join(DIR, "_resultados")).filter((x) => x.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(DIR, "_resultados", f), "utf8")) as { archivo: string; facturas: any[] };
    const ext = extname(r.archivo).toLowerCase();
    const folder = f.split("__")[0];
    const isPdf = ext === ".pdf";
    let uploaded: string | null = null;
    for (const [i, fa] of r.facturas.entries()) {
      const id = createHash("sha1").update(`${r.archivo}#${i}`).digest("hex").slice(0, 20);
      const ref = adminDb!.collection(INVOICES_COLLECTION).doc(id);
      if ((await ref.get()).exists && !FORCE) {
        console.log("ya existe, salto:", f, i);
        continue;
      }
      if (!uploaded) {
        uploaded = `invoices/${createHash("sha1").update(r.archivo).digest("hex").slice(0, 20)}${isPdf ? ".pdf" : ".jpg"}`;
        let data = readFileSync(r.archivo);
        if (!isPdf) {
          const out = join(tmpdir(), `inv-${randomUUID()}.jpg`);
          execFileSync("sips", ["-Z", "2000", "-s", "format", "jpeg", r.archivo, "--out", out], { stdio: "ignore" });
          data = readFileSync(out);
        }
        await bucket.file(uploaded).save(data, { contentType: isPdf ? "application/pdf" : "image/jpeg" });
      }
      const branch = fa.tienda === "la-fria" || fa.tienda === "colon" ? fa.tienda : folder === "la-fria" || folder === "colon" ? folder : null;
      await ref.set({
        archivo: r.archivo.split("/").slice(-2).join("/") + (r.facturas.length > 1 ? ` · ${fa.tienda ?? i + 1}` : ""),
        branch,
        proveedor: fa.proveedor ?? "",
        numero: fa.numero ?? "",
        fecha: fa.fecha ?? "",
        moneda: fa.moneda ?? "USD",
        total_factura: fa.total_factura ?? null,
        comentarios: fa.comentarios ?? "",
        lineas: (fa.lineas as any[]).map((l) => ({ id: randomUUID(), cantidad: l.cantidad ?? null, unidad: l.unidad ?? null, descripcion: l.descripcion ?? "", precio_unitario: l.precio_unitario ?? null, total_linea: l.total_linea ?? null, ...(l.piezas ? { piezas: l.piezas } : {}), ...(l.dudoso ? { dudoso: true, nota: l.nota ?? "" } : {}) })),
        photo_path: uploaded,
        photo_type: isPdf ? "pdf" : "image",
        order_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      console.log("subida:", f, i);
    }
  }
})();
