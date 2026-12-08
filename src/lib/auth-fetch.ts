import { auth } from "@/firebaseConfig";

/** fetch() for our admin-only API routes: adds the signed-in user's ID token. */
export async function authFetch(url: string, init: RequestInit = {}) {
  const token = await auth.currentUser?.getIdToken();
  return fetch(url, {
    ...init,
    headers: {
      ...init.headers,
      authorization: `Bearer ${token}`,
      ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}),
    },
  });
}
