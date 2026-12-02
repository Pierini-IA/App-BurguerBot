/**
 * Acciones sobre un pedido desde Cocina y Mostrador, por rol (ADR-004 / ADR-007).
 *
 * `accionesDisponibles(rol, estado, modalidad)` es la única regla del front sobre
 * qué botones ve cada rol. Es una función pura y espeja la tabla de transiciones de
 * `docs/DECISIONS.md` (ADR-007), que en el backend vive en `PedidoStateMachine`.
 * El backend sigue siendo la autoridad: si la regla quedara desfasada, responde
 * 403 (rol sin permiso) o 409 (transición inexistente) y el tablero lo informa.
 *
 * Módulo puro (sin React ni API) para poder testearlo sin navegador:
 * `e2e/acciones-pedido.spec.ts` (todas las combinaciones contra la tabla).
 */

import { EstadoPedido, Modalidad, type Pedido } from "@/types/api";
import { Rol } from "@/types/usuario";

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

interface Transicion {
  desde: EstadoPedido;
  hacia: EstadoPedido;
  roles: readonly Rol[];
  soloDelivery?: boolean;
}

const GESTION = [Rol.SUPERADMIN, Rol.ADMIN] as const;

/**
 * Tabla de ADR-007 con los cambios de ADR-015 (sin la columna BOT, que no usa estas pantallas).
 * CONFIRMADO no es destino de nada: solo quedan sus salidas, para pedidos viejos.
 * El orden importa: dentro de un mismo estado, la primera es la acción principal.
 */
export const TRANSICIONES: readonly Transicion[] = [
  { desde: EstadoPedido.PENDIENTE, hacia: EstadoPedido.EN_PREPARACION, roles: [...GESTION, Rol.COCINA] },
  { desde: EstadoPedido.CONFIRMADO, hacia: EstadoPedido.EN_PREPARACION, roles: [...GESTION, Rol.COCINA] },
  { desde: EstadoPedido.EN_PREPARACION, hacia: EstadoPedido.LISTO, roles: [...GESTION, Rol.COCINA] },
  { desde: EstadoPedido.LISTO, hacia: EstadoPedido.EN_CAMINO, roles: [...GESTION, Rol.MOSTRADOR], soloDelivery: true },
  { desde: EstadoPedido.LISTO, hacia: EstadoPedido.ENTREGADO, roles: [...GESTION, Rol.MOSTRADOR] },
  { desde: EstadoPedido.EN_CAMINO, hacia: EstadoPedido.ENTREGADO, roles: [...GESTION, Rol.MOSTRADOR] },
  { desde: EstadoPedido.PENDIENTE, hacia: EstadoPedido.CANCELADO, roles: GESTION },
  { desde: EstadoPedido.CONFIRMADO, hacia: EstadoPedido.CANCELADO, roles: GESTION },
  { desde: EstadoPedido.EN_PREPARACION, hacia: EstadoPedido.CANCELADO, roles: GESTION },
  // ADR-015: gestión cancela un LISTO (cliente que no retira); el stock no se devuelve.
  { desde: EstadoPedido.LISTO, hacia: EstadoPedido.CANCELADO, roles: GESTION },
];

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
 * Acciones que el rol puede hacer sobre un pedido en `estado` con `modalidad`.
 * Orden: primero la principal, después las alternativas y al final cancelar.
 * Un rol desconocido (o sin sesión) no tiene acciones.
 */
export function accionesDisponibles(
  rol: Rol | string | null | undefined,
  estado: EstadoPedido,
  modalidad: Modalidad
): AccionPedido[] {
  if (!rol) return [];
  const posibles = TRANSICIONES.filter(
    (t) =>
      t.desde === estado &&
      (t.roles as readonly string[]).includes(rol) &&
      (!t.soloDelivery || modalidad === Modalidad.DELIVERY)
  );

  let primariaAsignada = false;
  return posibles.map((t) => {
    const accion = ACCION_POR_DESTINO[t.hacia]!;
    const esCancelar = accion === "cancelar";
    const tono: TonoAccion = esCancelar ? "peligro" : primariaAsignada ? "secundaria" : "primaria";
    if (!esCancelar) primariaAsignada = true;
    return { accion, destino: t.hacia, label: LABEL[accion], tono, confirmar: esCancelar };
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
  rol: Rol | string = Rol.ADMIN
): { accion: AccionTicket; label: string } | null {
  const principal = accionesDisponibles(rol, pedido.estado, pedido.modalidad).find((a) => a.tono === "primaria");
  return principal ? { accion: principal.accion, label: principal.label } : null;
}
