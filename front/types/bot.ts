/**
 * Tipos de la personalización del bot y del simulador (capa L10, ADR-010).
 * Espejan `PersonalizacionBotDTO`, `PlantillaDTO` y `SimulacionBotDTO` del backend.
 */

export const PLANTILLAS_BOT = ["CLASICA", "CANCHERA", "PREMIUM", "AGIL"] as const;
export type PlantillaBotId = (typeof PLANTILLAS_BOT)[number];

export const TONOS = ["AMABLE", "CANCHERO", "ELEGANTE", "DIRECTO"] as const;
export type Tono = (typeof TONOS)[number];

export const REGISTROS = ["VOS", "USTED"] as const;
export type Registro = (typeof REGISTROS)[number];

export const EMOJIS = ["NINGUNO", "POCOS", "MUCHOS"] as const;
export type NivelEmojis = (typeof EMOJIS)[number];

export const LARGOS_RESPUESTA = ["MUY_CORTO", "CORTO", "DETALLADO"] as const;
export type LargoRespuesta = (typeof LARGOS_RESPUESTA)[number];

export const ESTILOS_CIERRE = ["NINGUNO", "PREGUNTA", "INVITACION", "AGRADECIMIENTO"] as const;
export type EstiloCierre = (typeof ESTILOS_CIERRE)[number];

export const MEDIOS_PAGO_BOT = ["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO", "QR"] as const;
export type MedioPagoBot = (typeof MEDIOS_PAGO_BOT)[number];

/** Límites de validación: los mismos `@Size`/`@DecimalMax` del backend. */
export const LIMITES_BOT = {
  nombreBot: 40,
  saludo: 300,
  fueraDeHorario: 300,
  zonasEnvio: 20,
  zona: 60,
  costoEnvioMax: 1_000_000,
  notas: 500,
  promosDestacadas: 5,
  promo: 120,
  textoMensaje: 1000,
  mensajesSimulacion: 15,
} as const;

export interface VozBot {
  nombreBot: string | null;
  tono: Tono;
  registro: Registro;
  emojis: NivelEmojis;
  largoRespuesta: LargoRespuesta;
  estiloCierre: EstiloCierre;
}

export interface MensajesBot {
  saludo: string | null;
  fueraDeHorario: string | null;
}

export interface NegocioBot {
  zonasEnvio: string[];
  /** Llega como número (BigDecimal serializado). `null` = no informado. */
  costoEnvio: number | null;
  mediosPago: MedioPagoBot[];
  notas: string | null;
  promosDestacadas: string[];
}

/** Personalización tal como la devuelve el GET (con defaults aplicados). */
export interface PersonalizacionBot {
  plantilla: PlantillaBotId | null;
  voz: VozBot;
  mensajes: MensajesBot;
  negocio: NegocioBot;
}

/** Plantilla rápida: solo llena la voz (sin nombre del bot). */
export interface PlantillaBot {
  id: PlantillaBotId;
  nombre: string;
  descripcion: string;
  voz: VozBot;
}

export type RolMensajeSimulacion = "CLIENTE" | "BOT";

export interface MensajeSimulacion {
  rol: RolMensajeSimulacion;
  texto: string;
}

export interface SimulacionRequest {
  /** Borrador sin guardar; si falta, el backend usa la personalización guardada. */
  personalizacion?: PersonalizacionBot;
  /** Historial completo (1..15); el último tiene que ser del CLIENTE. */
  mensajes: MensajeSimulacion[];
}

/** Tool que ejecutó el bot durante la simulación. `argumentos`/`resultado` son JSON libre. */
export interface AccionSimulada {
  tool: string;
  argumentos: unknown;
  resultado: unknown;
  /** `true` en las de escritura (no se persistió nada). */
  simulada: boolean;
}

export interface SimulacionResponse {
  respuesta: string;
  acciones: AccionSimulada[];
  mensajesUsados: number;
  limiteMensajes: number;
  /** Simulaciones que lleva el local hoy, contando esta (ADR-015). */
  pruebasHoy?: number;
  /** Tope diario de simulaciones del local; al superarlo el backend responde 429. */
  limiteDiario?: number;
}
