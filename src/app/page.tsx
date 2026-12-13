"use client";

import { useLoginUsers } from "@/hooks/useLoginUsers";
import LoginForm from "@/components/auth/LoginForm";
import { Spinner } from "@heroui/react";
import { useAuthStore } from "@/app/context/AuthProvider";

export default function LoginPage() {
  const { users, isLoading: usersIsLoading } = useLoginUsers();
  // Don't show the login while the saved session is still being checked, or while it is redirecting away.
  const checkingSession = useAuthStore((s) => s.isLoading || s.user?.role === "CASHIER" || s.user?.role === "ADMIN" || s.user?.role === "STORE_ADMIN");

  return (
    <main className="h-dvh max-h-full bg-background flex justify-center items-center px-8">
      {usersIsLoading || checkingSession ? (
        <div className="w-full flex justify-center">
          <Spinner />
        </div>
      ) : (
        <LoginForm users={users} />
      )}
    </main>
  );
}
