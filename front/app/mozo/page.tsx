"use client";

import { Suspense } from "react";
import { ProtectedRoute } from "@/components/shared/ProtectedRoute";
import { LocalProvider } from "@/lib/context/LocalContext";
import { MozoApp } from "@/components/mozo/MozoApp";
import { ROUTE_ROLES } from "@/lib/auth/route-access";

/**
 * Pantalla del mozo (ADR-019), pensada para el celular: mesas del salón con su estado,
 * carga de comandas que entran a cocina, pedido de cuenta y cobro con propina.
 *
 * La mesa abierta y el paso de carga viven en la URL (`?mesa=…&cargar=1`), así el botón
 * "atrás" del teléfono vuelve un paso en vez de sacar al mozo de la pantalla.
 */
export default function MozoPage() {
  return (
    <ProtectedRoute allowedRoles={ROUTE_ROLES["/mozo"]}>
      {/* Sin bloquear: sin conexión la pantalla arranca igual con lo guardado (ADR-024). */}
      <LocalProvider bloquearHastaCargar={false}>
        {/* useSearchParams necesita un límite de Suspense para el build estático. */}
        <Suspense fallback={null}>
          <MozoApp />
        </Suspense>
      </LocalProvider>
    </ProtectedRoute>
  );
}
