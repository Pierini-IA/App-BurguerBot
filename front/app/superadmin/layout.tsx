"use client";

import { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/hooks/useAuth";
import { AppShell } from "@/components/layout/app-shell";
import { superadminNav } from "@/components/layout/nav-config";
import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

/**
 * Layout del panel de SuperAdmin: mismo shell que el admin, con su propia navegación.
 * Protegido en el servidor por `middleware.ts` y en el cliente por `ProtectedRoute`
 * (antes solo lo hacía cada página, y `/superadmin/usuarios` había quedado sin guard).
 */
export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  return (
    <ProtectedRoute allowedRoles={ROUTE_ROLES["/superadmin"]}>
      <AppShell
        sections={superadminNav}
        area="Administración de Platto"
        account={{ name: user?.username ?? "", detail: "Super Admin" }}
        onLogout={handleLogout}
      >
        {children}
      </AppShell>
    </ProtectedRoute>
  );
}
