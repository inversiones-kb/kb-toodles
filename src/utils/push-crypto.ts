import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

// Web Push message encryption (RFC 8291, "aes128gcm"): only the subscribed browser can read the text,
// the push service in the middle cannot. push-crypto.test.ts checks it against the RFC's own example.

const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array | string, length: number) =>
  Buffer.from(hkdfSync("sha256", ikm, salt, info, length));

/** `p256dh` and `auth` are the subscription's keys (base64url). `fixed` is only for the test. */
export function encryptPush(text: string, p256dh: string, auth: string, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const theirs = Buffer.from(p256dh, "base64url");
  const ours = createECDH("prime256v1");
  if (fixed) ours.setPrivateKey(fixed.privateKey);
  else ours.generateKeys();
  const mine = ours.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);

  const info = Buffer.concat([Buffer.from("WebPush: info\0"), theirs, mine]);
  const ikm = hkdf(ours.computeSecret(theirs), Buffer.from(auth, "base64url"), info, 32);
  const cipher = createCipheriv("aes-128-gcm", hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(ikm, salt, "Content-Encoding: nonce\0", 12));
  // 0x02 marks the last (only) record.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096, 0);
  head[4] = mine.length;
  return Buffer.concat([salt, head, mine, body]);
}
