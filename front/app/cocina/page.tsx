"use client";

import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { LocalProvider } from "@/lib/context/LocalContext";
import { CocinaBoard } from "@/components/cocina/CocinaBoard";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

/**
 * Panel de Cocina.
 *
 * Pantalla operativa a pantalla completa (tablet-first): columnas por estado que
 * se actualizan en tiempo real (WebSocket) y, en cada pedido, solo las acciones
 * que el rol puede hacer (COCINA: Empezar → Marcar listo; ADR-007).
 */
export default function CocinaPage() {
  return (
    <ProtectedRoute allowedRoles={ROUTE_ROLES["/cocina"]}>
      <LocalProvider>
        <CocinaBoard />
      </LocalProvider>
    </ProtectedRoute>
  );
}
