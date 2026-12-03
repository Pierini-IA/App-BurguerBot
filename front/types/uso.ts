/**
 * Uso del canal de chat por local y por mes (ADR-020): `GET /api/local/uso` y
 * `GET /api/superadmin/uso`. Mismos nombres que `UsoDTO` del backend.
 */

/** Totales de un local en un mes. Los montos llegan como número. */
export interface UsoTotales {
  /** Mes YYYY-MM. */
  mes: string;
  /** Ventanas de 24 h en las que escribió el cliente. */
  conversaciones: number;
  mensajesCliente: number;
  /** Respuestas del bot que Meta aceptó. */
  mensajesBot: number;
  /** Respuestas a mano desde el inbox que Meta aceptó. */
  mensajesPersona: number;
  /** Pedidos del bot sin cancelados. */
  pedidosBot: number;
  /** Ingreso de los pedidos del bot (sin pendientes ni cancelados, como en reportes). */
  ventasBot: number;
  pedidosManuales: number;
  ventasManuales: number;
  pedidosSalon: number;
  ventasSalon: number;
  /** % de los pedidos del mes que entraron por el bot; null si no hubo pedidos. */
  porcentajePedidosBot: number | null;
  reservasBot: number;
  derivaciones: number;
  conversacionesConPersona: number;
}

export interface UsoCanal {
  /** Valor de ChannelName: WHATSAPP, INSTAGRAM_DM, MESSENGER, INSTAGRAM_COMMENT, FACEBOOK_COMMENT. */
  canal: string;
  nombre: string;
  conversaciones: number;
  mensajesCliente: number;
  pedidosBot: number;
}

export interface UsoDia {
  /** YYYY-MM-DD */
  fecha: string;
  conversaciones: number;
  pedidosBot: number;
}

export interface UsoResumen {
  mes: string;
  localNombre: string;
  telefonoLocal: string;
  totales: UsoTotales;
  anterior: UsoTotales;
  porCanal: UsoCanal[];
  diario: UsoDia[];
}

export interface UsoFilaLocal {
  localId: number;
  nombre: string;
  telefono: string;
  plan: string | null;
  totales: UsoTotales;
}

export interface UsoPorLocal {
  mes: string;
  locales: UsoFilaLocal[];
}
