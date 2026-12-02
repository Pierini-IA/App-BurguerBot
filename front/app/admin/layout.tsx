/**
 * Layout del Panel de Administración: shell Platto (sidebar carbón + hoja de contenido).
 * La navegación vive en `components/layout/nav-config.ts`.
 */

"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/hooks/useAuth";
import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { LocalProvider, useLocal } from "@/lib/context/LocalContext";
import { AppShell } from "@/components/layout/app-shell";
import { adminNav } from "@/components/layout/nav-config";
import { Rol } from "@/types/usuario";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute allowedRoles={ROUTE_ROLES["/admin"]}>
      <LocalProvider>
        <AdminLayoutContent>{children}</AdminLayoutContent>
      </LocalProvider>
    </ProtectedRoute>
  );
}

function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { hasFeature, planSuscripcion, nombreLocal } = useLocal();

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  return (
    <AppShell
      sections={adminNav(hasFeature, user?.rol)}
      area="Panel del local"
      account={{
        name: user?.username ?? "",
        detail: nombreLocal ?? (user?.rol === Rol.SUPERADMIN ? "Super Admin" : "Admin"),
        plan: planSuscripcion,
      }}
      onLogout={handleLogout}
    >
      {children}
    </AppShell>
  );
}
