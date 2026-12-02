/**
 * Estados del local (ADR-017): nombres, colores y transiciones efectivas que manda el backend
 * en `GET /api/local/estados`. Módulo puro (sin React ni API) para testearlo sin navegador.
 *
 * La fuente de verdad es el backend (`PedidoStateMachine` + la configuración del local).
 * `FLUJO_CLASICO` es solo el respaldo mientras carga o si el pedido falla: es la plantilla
 * Clásico, igual al comportamiento previo, para que los tableros nunca queden sin botones.
 */

import { EstadoPedido, Modalidad, OrigenPedido, type CanalPedido, type Pedido } from "@/types/api";
import type { ColorEstado, FaseLocal, FasePedido, FlujoEstados, TransicionLocal } from "@/types/estados";

const S = "ROLE_SUPERADMIN";
const A = "ROLE_ADMIN";
const C = "ROLE_COCINA";
const M = "ROLE_MOSTRADOR";

/** Nombres de la plantilla Clásico (= los de siempre del panel). */
export const NOMBRE_CLASICO: Record<FasePedido, string> = {
  [EstadoPedido.PENDIENTE]: "Pendiente",
  [EstadoPedido.EN_PREPARACION]: "En preparación",
  [EstadoPedido.LISTO]: "Listo",
  [EstadoPedido.EN_CAMINO]: "En camino",
  [EstadoPedido.ENTREGADO]: "Entregado",
  [EstadoPedido.CANCELADO]: "Cancelado",
};

const fase = (f: FasePedido, color: ColorEstado, extra: Partial<FaseLocal> = {}): FaseLocal => ({
  fase: f,
  nombre: NOMBRE_CLASICO[f],
  color,
  avisoActivo: false,
  avisoTexto: null,
  salteado: false,
  salteable: f === EstadoPedido.EN_PREPARACION || f === EstadoPedido.LISTO || f === EstadoPedido.EN_CAMINO,
  avisable: f !== EstadoPedido.PENDIENTE,
  nombreSistema: NOMBRE_CLASICO[f],
  ayuda: "",
  ...extra,
});

const t = (desde: EstadoPedido, hacia: EstadoPedido, roles: string[], soloDelivery = false): TransicionLocal => ({
  desde,
  hacia,
  roles,
  soloDelivery,
});

/** Plantilla Clásico: respaldo cuando no se pudo leer el flujo del local. */
export const FLUJO_CLASICO: FlujoEstados = {
  rubro: null,
  fases: [
    fase(EstadoPedido.PENDIENTE, "gris"),
    fase(EstadoPedido.EN_PREPARACION, "dorado"),
    fase(EstadoPedido.LISTO, "verde", { avisoActivo: true }),
    fase(EstadoPedido.EN_CAMINO, "violeta", { avisoActivo: true }),
    fase(EstadoPedido.ENTREGADO, "apagado"),
    fase(EstadoPedido.CANCELADO, "rojo"),
  ],
  transiciones: [
    t(EstadoPedido.PENDIENTE, EstadoPedido.EN_PREPARACION, [S, A, C]),
    t(EstadoPedido.CONFIRMADO, EstadoPedido.EN_PREPARACION, [S, A, C]),
    t(EstadoPedido.EN_PREPARACION, EstadoPedido.LISTO, [S, A, C]),
    t(EstadoPedido.LISTO, EstadoPedido.EN_CAMINO, [S, A, M], true),
    t(EstadoPedido.LISTO, EstadoPedido.ENTREGADO, [S, A, M]),
    t(EstadoPedido.EN_CAMINO, EstadoPedido.ENTREGADO, [S, A, M]),
    t(EstadoPedido.PENDIENTE, EstadoPedido.CANCELADO, [S, A]),
    t(EstadoPedido.CONFIRMADO, EstadoPedido.CANCELADO, [S, A]),
    t(EstadoPedido.EN_PREPARACION, EstadoPedido.CANCELADO, [S, A]),
    t(EstadoPedido.LISTO, EstadoPedido.CANCELADO, [S, A]),
  ],
  paleta: ["gris", "dorado", "naranja", "rojo", "rosa", "violeta", "azul", "cian", "verde", "apagado"],
  variables: ["{nombre}", "{numero}", "{local}", "{total}"],
};

/** Fase del sistema de un estado (CONFIRMADO, que es de datos viejos, cuenta como PENDIENTE). */
export function faseDe(estado: EstadoPedido): FasePedido {
  return estado === EstadoPedido.CONFIRMADO ? EstadoPedido.PENDIENTE : (estado as FasePedido);
}

/** Configuración de la fase en el local (o la de Clásico si el flujo no la trae). */
export function faseLocal(flujo: FlujoEstados | null | undefined, estado: EstadoPedido): FaseLocal {
  const f = faseDe(estado);
  return (
    flujo?.fases.find((x) => x.fase === f) ??
    FLUJO_CLASICO.fases.find((x) => x.fase === f) ??
    fase(f, "gris")
  );
}

/** Nombre visible del estado en el local. */
export function nombreEstado(flujo: FlujoEstados | null | undefined, estado: EstadoPedido): string {
  if (estado === EstadoPedido.CONFIRMADO) return "Confirmado";
  return faseLocal(flujo, estado).nombre;
}

/** ¿El nombre de la fase es el de Clásico? Entonces se usan los textos de siempre (botones, columnas). */
export function esNombreClasico(flujo: FlujoEstados | null | undefined, estado: EstadoPedido): boolean {
  const f = faseDe(estado);
  return faseLocal(flujo, f).nombre === NOMBRE_CLASICO[f];
}

/**
 * Título de una columna de tablero: el texto de siempre si el local no renombró la fase, o el
 * nombre del local.
 */
export function tituloColumna(flujo: FlujoEstados | null | undefined, estado: EstadoPedido, tituloClasico: string): string {
  return esNombreClasico(flujo, estado) ? tituloClasico : faseLocal(flujo, estado).nombre;
}

/** ¿El local saltea este paso? */
export function estaSalteada(flujo: FlujoEstados | null | undefined, estado: EstadoPedido): boolean {
  return faseLocal(flujo, estado).salteado;
}

/**
 * Una columna de un paso salteado no se muestra, salvo que tenga pedidos (quedaron de antes del
 * cambio de configuración y hay que poder terminarlos).
 */
export function mostrarColumna(
  flujo: FlujoEstados | null | undefined,
  estado: EstadoPedido,
  pedidos: readonly Pick<Pedido, "estado">[]
): boolean {
  if (!estaSalteada(flujo, estado)) return true;
  const f = faseDe(estado);
  return pedidos.some((p) => faseDe(p.estado) === f);
}

/**
 * Clase del punto de color de cada token. El color es decorativo: el texto del estado va siempre
 * en `foreground` (contraste AA en claro y oscuro), así que ningún token puede volverlo ilegible.
 */
export const CLASE_PUNTO: Record<ColorEstado, string> = {
  gris: "bg-muted-foreground",
  dorado: "bg-primary",
  naranja: "bg-orange-500",
  rojo: "bg-destructive",
  rosa: "bg-pink-500",
  violeta: "bg-violet-500",
  azul: "bg-sky-500",
  cian: "bg-cyan-500",
  verde: "bg-emerald-500",
  apagado: "bg-foreground/40",
};

/** Nombre legible de cada token (para el selector de color). */
export const NOMBRE_COLOR: Record<ColorEstado, string> = {
  gris: "Gris",
  dorado: "Dorado",
  naranja: "Naranja",
  rojo: "Rojo",
  rosa: "Rosa",
  violeta: "Violeta",
  azul: "Azul",
  cian: "Cian",
  verde: "Verde",
  apagado: "Apagado",
};

export function clasePunto(color: string | null | undefined): string {
  return CLASE_PUNTO[(color ?? "gris") as ColorEstado] ?? CLASE_PUNTO.gris;
}

/** Clase del punto para un estado del local. */
export function puntoEstado(flujo: FlujoEstados | null | undefined, estado: EstadoPedido): string {
  if (estado === EstadoPedido.CONFIRMADO) return CLASE_PUNTO.azul;
  return clasePunto(faseLocal(flujo, estado).color);
}

/** Transiciones efectivas que salen de `estado` para `rol` y `modalidad`, en el orden del backend. */
export function transicionesDesde(
  flujo: FlujoEstados | null | undefined,
  rol: string | null | undefined,
  estado: EstadoPedido,
  modalidad: Modalidad
): TransicionLocal[] {
  if (!rol) return [];
  const f = flujo ?? FLUJO_CLASICO;
  return f.transiciones.filter(
    (tr) => tr.desde === estado && tr.roles.includes(rol) && (!tr.soloDelivery || modalidad === Modalidad.DELIVERY)
  );
}

// ==================== Canal ====================

export const NOMBRE_CANAL: Record<CanalPedido, string> = {
  WHATSAPP: "WhatsApp",
  INSTAGRAM_DM: "Instagram",
  MESSENGER: "Messenger",
};

/**
 * Canal por el que entró el pedido. Los pedidos del bot anteriores a ADR-017 no lo tienen
 * guardado: se muestran como WhatsApp, que era el único canal de pedidos.
 */
export function canalDelPedido(pedido: Pick<Pedido, "canal" | "origenPedido">): CanalPedido | null {
  if (pedido.canal) return pedido.canal;
  return pedido.origenPedido === OrigenPedido.BOT ? "WHATSAPP" : null;
}

/** "Instagram", "WhatsApp"… o null si se cargó en el panel. */
export function nombreCanal(pedido: Pick<Pedido, "canal" | "origenPedido">): string | null {
  const canal = canalDelPedido(pedido);
  return canal ? NOMBRE_CANAL[canal] : null;
}
