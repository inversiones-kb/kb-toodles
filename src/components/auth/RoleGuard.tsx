"use client";

import { useEffect } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { Spinner } from "@heroui/react";
import { rolesOf, UserRole } from "@/types/user.types";
import { useAuthStore } from "@/app/context/AuthProvider";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { BusinessBranch } from "@/types/businessBranch.types";

interface RoleGuardProps {
  children: React.ReactNode;
  allowedRoles: UserRole[];
}

export default function RoleGuard({ children, allowedRoles }: RoleGuardProps) {
  const isLoading = useAuthStore((state) => state.isLoading);
  const user = useAuthStore((state) => state.user);
  const router = useBranchRouter();
  const nextRouter = useRouter();
  const pathname = usePathname();

  const currentBranch = useParams().branch as BusinessBranch;

  // Every power the person has: the main role plus the extra ones (a cashier who is also the store administrator).
  const roles = user ? rolesOf(user) : [];
  const allowed = roles.some((r) => allowedRoles.includes(r));
  // Someone whose only dashboard power is the store's payroll sees nothing of the dashboard but the day sheet.
  const onDashboard = pathname.includes("/dashboard");
  const stray = !!user && !roles.includes("ADMIN") && roles.includes("STORE_ADMIN") && onDashboard && !pathname.includes("/dashboard/nomina/dia");

  useEffect(() => {
    // Solo actuamos cuando Firebase haya terminado de cargar la sesión
    if (isLoading) return;
    if (!user) {
      // No está logueado: de vuelta al login de esta tienda
      // A shared link brings her back here once she signs in.
      nextRouter.replace(`/${currentBranch}?next=${encodeURIComponent(pathname + window.location.search)}`);
    } else if (!allowed) {
      // Está logueado, pero NO tiene permiso para esta ruta: se le lleva a lo que sí puede usar.
      if (roles.includes("CASHIER")) router.replace("/cajero");
      else if (roles.includes("ADMIN")) router.replace("/dashboard/hoy");
      else if (roles.includes("STORE_ADMIN")) nextRouter.replace(`/${user.branch}/dashboard/nomina/dia`);
      else router.replace("/unauthorized"); // Ruta genérica de "Sin acceso"
    } else if (stray) {
      nextRouter.replace(`/${user.branch}/dashboard/nomina/dia`);
    } else if (!roles.includes("ADMIN") && currentBranch !== user.branch) {
      // Cajero o administrador de tienda en la branch de url equivocada: a su branch real.
      nextRouter.push(pathname.replace(`/${currentBranch}`, `/${user.branch}`));
    }
  }, [isLoading, user, allowed, stray, router, pathname]);

  // Mientras carga o si no tiene permisos, no renderizamos el HTML protegido
  // para evitar parpadeos de información sensible.
  if (isLoading || !user || !allowed || stray) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Spinner size="lg" color="primary" label="Verificando permisos..." />
      </div>
    );
  }

  return <>{children}</>;
}
