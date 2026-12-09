import { useEffect, useState } from "react";
import type { User } from "@/validations/user.validations";

/** The people shown on the login screen. Comes from the server: the browser cannot read `users` before signing in. */
export function useLoginUsers(branch?: string) {
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  useEffect(() => {
    fetch(`/api/login-users${branch ? `?branch=${branch}` : ""}`)
      .then((res) => res.json())
      .then((body) => setUsers(body.users ?? []))
      .catch(() => setUsers([]))
      .finally(() => setIsLoading(false));
  }, [branch]);
  // The login form only reads name, last name and email.
  return { users, isLoading };
}
