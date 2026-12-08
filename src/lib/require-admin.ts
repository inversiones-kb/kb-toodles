import { createRemoteJWKSet, jwtVerify } from "jose";
import { adminDb } from "@/config/firebase-admin";

// Verifies a Firebase ID token with jose directly: importing
// firebase-admin/auth can crash a route at load time (see
// src/config/firebase-admin-auth.ts).
const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

/** For route handlers: reads `Authorization: Bearer <idToken>`. */
export function isAdminRequest(request: Request): Promise<boolean> {
  return isAdminToken(request.headers.get("authorization")?.replace(/^Bearer /, ""));
}

/** The uid of the signed-in, active ADMIN making this request, or null. */
export async function adminUidOf(request: Request): Promise<string | null> {
  return adminUidFromToken(request.headers.get("authorization")?.replace(/^Bearer /, ""));
}

/** True only for the ID token of a signed-in, active ADMIN user. */
export async function isAdminToken(token: string | undefined): Promise<boolean> {
  return (await adminUidFromToken(token)) !== null;
}

/** True for the ID token of any signed-in, active user (cashiers included). */
export async function isUserToken(token: string | undefined): Promise<boolean> {
  return (await userFromToken(token)) !== null;
}

async function adminUidFromToken(token: string | undefined): Promise<string | null> {
  const user = await userFromToken(token);
  return user?.role === "ADMIN" ? user.uid : null;
}

async function userFromToken(token: string | undefined): Promise<{ uid: string; role: string } | null> {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!token || !projectId || !adminDb) return null;
  let uid: string | undefined;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      algorithms: ["RS256"],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
    });
    uid = payload.sub;
  } catch (error) {
    // Says whether the token was bad or Google's keys could not be fetched.
    console.error("Sesión rechazada:", error instanceof Error ? `${error.name}: ${error.message}` : error);
    return null;
  }
  if (!uid) return null;
  const user = (await adminDb.collection("users").doc(uid).get()).data();
  return user && user.is_active === true && !user.is_deleted ? { uid, role: String(user.role) } : null;
}
