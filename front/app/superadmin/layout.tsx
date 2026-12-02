"use client";

import { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/hooks/useAuth";
import { AppShell } from "@/components/layout/app-shell";
import { superadminNav } from "@/components/layout/nav-config";

/**
 * Layout del panel de SuperAdmin: mismo shell que el admin, con su propia navegación.
 * La protección por rol la hace cada página con `ProtectedRoute`.
 */
export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  return (
    <AppShell
      sections={superadminNav}
      area="Administración de Platto"
      account={{ name: user?.username ?? "", detail: "Super Admin" }}
      onLogout={handleLogout}
    >
      {children}
    </AppShell>
  );
}
