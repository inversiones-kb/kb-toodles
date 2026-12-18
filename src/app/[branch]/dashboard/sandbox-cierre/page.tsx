"use client";

import RoleGuard from "@/components/auth/RoleGuard";
import CloseForm from "@/components/cajero/CloseForm";

// Only the app admin: the close screen with a made-up shift, to try the UI without saving anything.
export default function SandboxClosePage() {
  return (
    <RoleGuard allowedRoles={["ADMIN"]}>
      <CloseForm sandbox />
    </RoleGuard>
  );
}
