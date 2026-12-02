"use client";

import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { LocalProvider } from "@/lib/context/LocalContext";
import { MostradorBoard } from "@/components/mostrador/MostradorBoard";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

/**
 * Vista de Mostrador.
 *
 * Pantalla operativa para el mostrador: lista de pedidos en curso con impresión
 * de comanda (formato ~80 mm) y avance de estado. La usan MOSTRADOR (ADR-004),
 * ADMIN y COCINA (que ya la usaba antes de existir el rol).
 */
export default function MostradorPage() {
  return (
    <ProtectedRoute allowedRoles={ROUTE_ROLES["/mostrador"]}>
      <LocalProvider>
        <MostradorBoard />
      </LocalProvider>
    </ProtectedRoute>
  );
}
