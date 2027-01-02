import { anthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { liveDebts } from "@/lib/debts";
import { invoiceBucket, photoUrl } from "@/lib/invoice-imports";
import { adminUidOf } from "@/lib/require-admin";
import { paperDay } from "@/utils/debts";
import { currencyFor } from "@/utils/invoice-match";
import { uniqueSuppliers } from "@/utils/orders.utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const body = z.object({ file: z.string().max(6_000_000).regex(/^data:(image\/jpeg|application\/pdf);base64,/) });
const text = z.string().nullish().catch(null);
const read = z.object({
  tipo: z.enum(["factura", "pago"]).catch("factura"),
  proveedor: text,
  numero: z.coerce.string().nullish().catch(null),
  fecha: text,
  moneda: z.enum(["USD", "COP", "BS"]).nullish().catch(null),
  total: z.number().positive().nullish().catch(null),
});

// POST /api/debts/scan {file} — reads only the heading of ONE paper (an invoice, or the proof of a payment) and keeps
// its photo. It writes nothing on anyone's account: she checks the card and saves.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Archivo no válido o muy grande", 400);
  const [head, base64] = parsed.data.file.split(",");
  const pdf = head.includes("pdf");
  const data = Buffer.from(base64, "base64");
  const [debts, providers] = await Promise.all([liveDebts(), adminDb.collection("providers").get()]);
  const names = uniqueSuppliers([...debts.map((d) => d.creditor), ...providers.docs.filter((d) => !d.data().is_deleted).map((d) => String(d.data().name ?? ""))]);

  let paper: z.infer<typeof read>;
  try {
    const r = await generateText({
      model: anthropic("claude-sonnet-5-5"),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Foto (o PDF) de un papel de cuentas de un comercio en Venezuela: una factura o nota de COMPRA, o el comprobante de un PAGO o abono a un proveedor. Puede ser impreso o escrito a mano. Responde SOLO un JSON:
{"tipo":"factura"|"pago","proveedor":"a quién se le compra o se le paga, o null","numero":"número de factura o nota, o null","fecha":"AAAA-MM-DD o null","moneda":"USD"|"COP"|"BS","total":número o null}
"total" es el total final a pagar (o lo pagado). Aquí el punto suele separar los miles: "6.000" es 6000. No inventes: si no se lee, null.
Si el proveedor es uno de estos, escríbelo exactamente así: ${names.join(" | ") || "(ninguno todavía)"}`,
            },
            pdf ? { type: "file", data, mediaType: "application/pdf" } : { type: "image", image: data },
          ],
        },
      ],
    });
    paper = read.parse(JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]));
  } catch (error) {
    console.error("Debt paper read failed", error);
    return fail("No se pudo leer el papel. Toma la foto de nuevo, con buena luz.", 502);
  }

  const path = `debts/${randomUUID()}${pdf ? ".pdf" : ".jpg"}`;
  await invoiceBucket().file(path).save(data, { contentType: pdf ? "application/pdf" : "image/jpeg" });
  // The model sometimes says dollars for a peso paper; the size of the figure settles it.
  const currency = paper.moneda === "BS" ? "BS" : currencyFor(paper.moneda ?? "USD", [paper.total ?? null]);
  return NextResponse.json({
    success: true,
    paper: {
      kind: paper.tipo,
      supplier: paper.proveedor ?? "",
      number: paper.numero ?? "",
      date: paperDay(paper.fecha ?? ""),
      currency,
      total: paper.total ?? null,
      photo: path,
      photo_url: await photoUrl(path).catch(() => ""),
    },
  });
}
