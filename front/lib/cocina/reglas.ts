/**
 * Acciones sobre un pedido desde Cocina, Mostrador y el detalle del admin, por rol
 * (ADR-004 / ADR-007 / ADR-017).
 *
 * `accionesDisponibles(rol, estado, modalidad, flujo)` es la única regla del front sobre
 * qué botones ve cada rol. Ya no copia la tabla de `PedidoStateMachine`: la lee de las
 * transiciones efectivas del local (`GET /api/local/estados`, que respetan los pasos
 * salteados). Sin flujo usa la plantilla Clásico. El backend sigue siendo la autoridad:
 * 403 (rol sin permiso) o 409 (transición inexistente) y el tablero lo informa.
 *
 * Módulo puro (sin React ni API) para poder testearlo sin navegador:
 * `e2e/acciones-pedido.spec.ts` (todas las combinaciones contra la tabla de ADR-007).
 */

import { EstadoPedido, Modalidad, type Pedido } from "@/types/api";
import { Rol } from "@/types/usuario";
import type { FlujoEstados } from "@/types/estados";
import { FLUJO_CLASICO, esNombreClasico, nombreEstado, transicionesDesde } from "@/lib/pedidos/flujo";

export type AccionTicket = "iniciar" | "listo" | "en-camino" | "entregar" | "cancelar";

/** Peso visual del botón: el paso natural, una alternativa o algo destructivo. */
export type TonoAccion = "primaria" | "secundaria" | "peligro";

export interface AccionPedido {
  accion: AccionTicket;
  /** Estado al que lleva la acción. */
  destino: EstadoPedido;
  /** Texto del botón. */
  label: string;
  tono: TonoAccion;
  /** Si hay que pedir confirmación antes de ejecutarla (cancelar). */
  confirmar: boolean;
}

const ACCION_POR_DESTINO: Record<EstadoPedido, AccionTicket | null> = {
  [EstadoPedido.PENDIENTE]: null,
  [EstadoPedido.CONFIRMADO]: null,
  [EstadoPedido.EN_PREPARACION]: "iniciar",
  [EstadoPedido.LISTO]: "listo",
  [EstadoPedido.EN_CAMINO]: "en-camino",
  [EstadoPedido.ENTREGADO]: "entregar",
  [EstadoPedido.CANCELADO]: "cancelar",
};

const LABEL: Record<AccionTicket, string> = {
  iniciar: "Empezar",
  listo: "Marcar listo",
  "en-camino": "Marcar en camino",
  entregar: "Entregar",
  cancelar: "Cancelar pedido",
};

/**
 * Texto del botón: el de siempre si el local no renombró la fase destino; si la renombró,
 * "Pasar a «nombre»" (ej. "Pasar a Armando tu pote"). Cancelar no cambia.
 */
export function labelAccion(accion: AccionTicket, destino: EstadoPedido, flujo: FlujoEstados = FLUJO_CLASICO): string {
  if (accion === "cancelar" || esNombreClasico(flujo, destino)) return LABEL[accion];
  return `Pasar a ${nombreEstado(flujo, destino)}`;
}

/**
 * Acciones que el rol puede hacer sobre un pedido en `estado` con `modalidad`, según el flujo
 * efectivo del local (`GET /api/local/estados`; sin flujo, la plantilla Clásico).
 * Orden: primero la principal, después las alternativas y al final cancelar.
 * Un rol desconocido (o sin sesión) no tiene acciones.
 */
export function accionesDisponibles(
  rol: Rol | string | null | undefined,
  estado: EstadoPedido,
  modalidad: Modalidad,
  flujo: FlujoEstados = FLUJO_CLASICO
): AccionPedido[] {
  if (!rol) return [];
  const posibles = transicionesDesde(flujo, rol, estado, modalidad).filter(
    (t) => ACCION_POR_DESTINO[t.hacia] !== null
  );
  // Cancelar siempre al final, aunque el backend la mande antes de un atajo.
  const ordenadas = [
    ...posibles.filter((t) => t.hacia !== EstadoPedido.CANCELADO),
    ...posibles.filter((t) => t.hacia === EstadoPedido.CANCELADO),
  ];

  let primariaAsignada = false;
  return ordenadas.map((t) => {
    const accion = ACCION_POR_DESTINO[t.hacia]!;
    const esCancelar = accion === "cancelar";
    const tono: TonoAccion = esCancelar ? "peligro" : primariaAsignada ? "secundaria" : "primaria";
    if (!esCancelar) primariaAsignada = true;
    return { accion, destino: t.hacia, label: labelAccion(accion, t.hacia, flujo), tono, confirmar: esCancelar };
  });
}

/** Imprimir la comanda: MOSTRADOR (ADR-004) y gestión. */
export function puedeImprimir(rol: Rol | string | null | undefined): boolean {
  return rol === Rol.MOSTRADOR || rol === Rol.ADMIN || rol === Rol.SUPERADMIN;
}

/** Estados que siguen "vivos" en los tableros (lo que devuelve `GET /cocina/pedidos`). */
export const ESTADOS_ACTIVOS: ReadonlySet<EstadoPedido> = new Set([
  EstadoPedido.PENDIENTE,
  EstadoPedido.CONFIRMADO,
  EstadoPedido.EN_PREPARACION,
  EstadoPedido.LISTO,
  EstadoPedido.EN_CAMINO,
]);

/**
 * Compatibilidad con el detalle de pedido del admin: la acción principal del
 * pedido para un rol (ADMIN por defecto), o `null` si no tiene próximo paso.
 */
export function accionParaEstado(
  pedido: Pedido,
  rol: Rol | string = Rol.ADMIN,
  flujo: FlujoEstados = FLUJO_CLASICO
): { accion: AccionTicket; label: string } | null {
  const principal = accionesDisponibles(rol, pedido.estado, pedido.modalidad, flujo).find((a) => a.tono === "primaria");
  return principal ? { accion: principal.accion, label: principal.label } : null;
}
