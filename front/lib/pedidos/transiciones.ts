/**
 * Transiciones de estado que puede hacer un ADMIN desde el panel (ADR-007, docs/DECISIONS.md).
 *
 * Es un espejo de `PedidoStateMachine` del backend, solo para decidir qué botones mostrar:
 * la validación real la hace el backend (409 si la transición no existe, 403 si el rol no puede).
 */

import { EstadoPedido, Modalidad, type Pedido } from "@/types/api";

export interface TransicionAdmin {
  hacia: EstadoPedido;
  /** Texto del botón. */
  label: string;
  /** Las destructivas (cancelar) piden confirmación. */
  destructiva?: boolean;
}

const CANCELAR: TransicionAdmin = { hacia: EstadoPedido.CANCELADO, label: "Cancelar pedido", destructiva: true };

/** Aristas del grafo de ADR-007 disponibles para ADMIN según el estado y la modalidad del pedido. */
export function transicionesAdmin(pedido: Pick<Pedido, "estado" | "modalidad">): TransicionAdmin[] {
  switch (pedido.estado) {
    case EstadoPedido.PENDIENTE:
    case EstadoPedido.CONFIRMADO:
      return [{ hacia: EstadoPedido.EN_PREPARACION, label: "Empezar preparación" }, CANCELAR];
    case EstadoPedido.EN_PREPARACION:
      return [{ hacia: EstadoPedido.LISTO, label: "Marcar listo" }, CANCELAR];
    case EstadoPedido.LISTO:
      return pedido.modalidad === Modalidad.DELIVERY
        ? [
            { hacia: EstadoPedido.EN_CAMINO, label: "Marcar en camino" },
            { hacia: EstadoPedido.ENTREGADO, label: "Marcar entregado" },
          ]
        : [{ hacia: EstadoPedido.ENTREGADO, label: "Marcar entregado" }];
    case EstadoPedido.EN_CAMINO:
      return [{ hacia: EstadoPedido.ENTREGADO, label: "Marcar entregado" }];
    default:
      // ENTREGADO y CANCELADO son estados finales.
      return [];
  }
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
