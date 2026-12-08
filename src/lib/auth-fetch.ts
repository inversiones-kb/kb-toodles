import { auth } from "@/firebaseConfig";

/** fetch() for our admin-only API routes: adds the signed-in user's ID token. */
export async function authFetch(url: string, init: RequestInit = {}) {
  const send = async (refresh: boolean) => {
    const token = await auth.currentUser?.getIdToken(refresh);
    return fetch(url, {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${token}`,
        ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}),
      },
    });
  };
  const res = await send(false);
  // A rejected session did nothing on the server, so it is safe to try once more with a fresh token.
  return res.status === 401 ? send(true) : res;
}
