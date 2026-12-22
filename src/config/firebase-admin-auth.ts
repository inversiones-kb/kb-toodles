import { getAdminApp } from "./firebase-admin-app";

// The few Firebase Auth admin calls the app needs, over Google's REST API instead of `firebase-admin/auth`: that package pulls in
// jwks-rsa -> jose, which is ESM-only and crashes on Vercel ("require() of ES Module ... not supported"). Same shape as the SDK's
// `adminAuth` (createUser / updateUser / deleteUser, errors carry `code`) so callers do not change.
const call = async (method: string, body: object) => {
  const app = getAdminApp();
  const { access_token } = await app.options.credential!.getAccessToken();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT_ID}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${access_token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = String(data?.error?.message ?? res.status);
    throw Object.assign(new Error(message), { code: message.startsWith("EMAIL_EXISTS") ? "auth/email-already-exists" : `auth/${message.toLowerCase()}` });
  }
  return data;
};

export const adminAuth = {
  createUser: async (u: { email: string; password: string; displayName?: string }) => ({ uid: String((await call("accounts", u)).localId) }),
  updateUser: async (uid: string, { disabled, ...u }: { password?: string; disabled?: boolean }) =>
    void (await call("accounts:update", { localId: uid, ...u, ...(disabled === undefined ? {} : { disableUser: disabled }) })),
  deleteUser: async (uid: string) => void (await call("accounts:delete", { localId: uid })),
  /** Read-only: the uid of an email, or null. */
  uidOfEmail: async (email: string) => (await call("accounts:lookup", { email: [email] })).users?.[0]?.localId ?? null,
};
