"use client";

/**
 * Estados de pedidos del local (estados editables v1, ADR-017). Solo ADMIN y SUPERADMIN
 * (route-access de /admin); el backend además responde 403 al PUT de COCINA/MOSTRADOR.
 */

import { EstadosEditor } from "@/components/estados/estados-editor";

export default function EstadosPage() {
  return <EstadosEditor />;
}
