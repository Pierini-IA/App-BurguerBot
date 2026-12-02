/**
 * Transiciones de estado que puede hacer un ADMIN desde el panel (ADR-007, docs/DECISIONS.md).
 *
 * Salen del flujo efectivo del local (`GET /api/local/estados`, ADR-017), que ya respeta los
 * pasos salteados; sin flujo, la plantilla Clásico. Solo deciden qué botones mostrar: la
 * validación real la hace el backend (409 si la transición no existe, 403 si el rol no puede).
 */

import { EstadoPedido, type Pedido } from "@/types/api";
import { Rol } from "@/types/usuario";
import type { FlujoEstados } from "@/types/estados";
import { FLUJO_CLASICO, esNombreClasico, nombreEstado, transicionesDesde } from "./flujo";

export interface TransicionAdmin {
  hacia: EstadoPedido;
  /** Texto del botón. */
  label: string;
  /** Las destructivas (cancelar) piden confirmación. */
  destructiva?: boolean;
  /** Si al hacerla se devuelve el stock de los ingredientes (cancelar un LISTO no lo devuelve). */
  devuelveStock?: boolean;
}

/** Textos de siempre (plantilla Clásico) por destino. */
const LABEL_CLASICO: Partial<Record<EstadoPedido, string>> = {
  [EstadoPedido.EN_PREPARACION]: "Empezar preparación",
  [EstadoPedido.LISTO]: "Marcar listo",
  [EstadoPedido.EN_CAMINO]: "Marcar en camino",
  [EstadoPedido.ENTREGADO]: "Marcar entregado",
  [EstadoPedido.CANCELADO]: "Cancelar pedido",
};

/**
 * Aristas disponibles para ADMIN según el estado, la modalidad y el flujo del local.
 * Cancelar va al final y es destructiva; desde LISTO no devuelve el stock (ADR-015).
 * ENTREGADO y CANCELADO son finales (sin aristas).
 */
export function transicionesAdmin(
  pedido: Pick<Pedido, "estado" | "modalidad">,
  flujo: FlujoEstados = FLUJO_CLASICO
): TransicionAdmin[] {
  const aristas = transicionesDesde(flujo, Rol.ADMIN, pedido.estado, pedido.modalidad);
  const avances = aristas.filter((t) => t.hacia !== EstadoPedido.CANCELADO);
  const cancelar = aristas.filter((t) => t.hacia === EstadoPedido.CANCELADO);

  return [...avances, ...cancelar].map((t): TransicionAdmin => {
    if (t.hacia === EstadoPedido.CANCELADO) {
      return {
        hacia: t.hacia,
        label: LABEL_CLASICO[EstadoPedido.CANCELADO]!,
        destructiva: true,
        devuelveStock: pedido.estado !== EstadoPedido.LISTO,
      };
    }
    const label = esNombreClasico(flujo, t.hacia)
      ? (LABEL_CLASICO[t.hacia] ?? nombreEstado(flujo, t.hacia))
      : `Pasar a ${nombreEstado(flujo, t.hacia)}`;
    return { hacia: t.hacia, label };
  });
}

/** Mensaje de error legible para un cambio de estado rechazado por el backend. */
export function mensajeErrorTransicion(status: number | undefined, detalle: string | undefined): string {
  if (status === 409) {
    return `No se puede hacer ese cambio de estado${detalle ? `: ${detalle}` : "."}`;
  }
  if (status === 403) {
    return `Tu usuario no tiene permiso para ese cambio${detalle ? `: ${detalle}` : "."}`;
  }
  return detalle || "No se pudo actualizar el pedido. Probá de nuevo.";
}
