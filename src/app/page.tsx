"use client";

import { useLoginUsers } from "@/hooks/useLoginUsers";
import LoginForm from "@/components/auth/LoginForm";
import { Spinner } from "@heroui/react";

export default function LoginPage() {
  const { users, isLoading: usersIsLoading } = useLoginUsers();

  return (
    <main className="h-dvh max-h-full bg-background flex justify-center items-center px-8">
      {usersIsLoading ? (
        <div className="w-full flex justify-center">
          <Spinner />
        </div>
      ) : (
        <LoginForm users={users} />
      )}
    </main>
  );
}
