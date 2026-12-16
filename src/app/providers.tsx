"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { HeroUIProvider } from "@heroui/react";
import { useBranchRouter } from "@/hooks/useBranchRouter";

export interface ProvidersProps {
  children: React.ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  const router = useBranchRouter();

  // Venezuela writes dates day-month-year: every HeroUI date field and calendar follows this locale, not the browser's (which would show month first on an English browser).
  return (
    <HeroUIProvider navigate={router.push} locale="es-VE">
      {children}
    </HeroUIProvider>
  );
}
