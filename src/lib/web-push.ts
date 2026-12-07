import { importJWK, SignJWT } from "jose";
import { encryptPush } from "@/utils/push-crypto";

// Web Push: a signed (VAPID) POST to the browser's push service, with the text encrypted for that browser.
// Without the subscription's keys it goes empty and public/sw.js shows its generic text.

/** Only the browsers' own push services: a stored endpoint is a URL this server will call. */
export const isPushEndpoint = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(hostname);
  } catch {
    return false;
  }
};

export type PushSubscriptionData = { endpoint: string; keys?: { p256dh: string; auth: string } };

/** Wakes one subscription; returns the push service's HTTP status (404/410 = gone). */
export async function sendPush({ endpoint, keys }: PushSubscriptionData, message: object): Promise<number> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const d = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !d) throw new Error("VAPID keys are not configured");
  const raw = Buffer.from(publicKey, "base64url"); // 0x04 || x (32) || y (32)
  const key = await importJWK(
    { kty: "EC", crv: "P-256", d, x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33, 65).toString("base64url") },
    "ES256",
  );
  const jwt = await new SignJWT({ aud: new URL(endpoint).origin, sub: "https://kb-toodles.vercel.app" })
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setExpirationTime("12h")
    .sign(key);
  const body = keys ? new Uint8Array(encryptPush(JSON.stringify(message), keys.p256dh, keys.auth)) : undefined;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      TTL: "43200",
      Urgency: "normal",
      Authorization: `vapid t=${jwt}, k=${publicKey}`,
      ...(body ? { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" } : {}),
    },
    body,
  });
  return res.status;
}
