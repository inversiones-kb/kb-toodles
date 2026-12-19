import type { Metadata } from "next";
import { adminDb } from "@/config/firebase-admin";
import { CountList, countListRef } from "@/lib/count-lists";

/** The list's name as the page title, so the link says what it is in WhatsApp before being opened. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const list = adminDb && /^[0-9a-f]{32}$/.test(token) ? ((await countListRef(token).get().catch(() => null))?.data() as CountList | undefined) : undefined;
  const title = list && !list.is_deleted ? `Pedido: ${list.title}` : "Lista para pedir";
  const description = "Toca para indicar cuánto pedir de cada producto.";
  return { title, description, openGraph: { title, description, images: "/icon-512.png" }, robots: { index: false } };
}

export default function CountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
