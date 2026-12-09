"use client";

import { useLoginUsers } from "@/hooks/useLoginUsers";
import LoginForm from "@/components/auth/LoginForm";
import { Spinner } from "@heroui/react";
import { BusinessBranch } from "@/types/businessBranch.types";
import { useParams } from "next/navigation";

export default function BranchLoginPage() {
  const branch = useParams().branch as BusinessBranch;

  const { users, isLoading: usersIsLoading } = useLoginUsers(branch);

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
