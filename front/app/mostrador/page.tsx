"use client";

import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { LocalProvider } from "@/lib/context/LocalContext";
import { MostradorBoard } from "@/components/mostrador/MostradorBoard";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

/**
 * Vista de Mostrador.
 *
 * Pantalla operativa para el mostrador: columnas por estado, impresión de comanda
 * (~80 mm) y las acciones del rol (MOSTRADOR: en camino y entregar; ADR-007).
 * La usan MOSTRADOR (ADR-004), ADMIN y COCINA (solo lectura, ya la usaba antes).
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
