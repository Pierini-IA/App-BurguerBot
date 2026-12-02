/**
 * Tipos del inbox de conversaciones (`/api/local/inbox`, ADR-013).
 * Coinciden con `com.dioburger.inbox.InboxDTO` del backend.
 */

/**
 * Canal de Meta (enum `ChannelName` del backend). WHATSAPP, INSTAGRAM_DM y MESSENGER son chats
 * privados (el bot toma pedidos, ventana de 24 h); los *_COMMENT son comentarios públicos (ADR-016).
 */
export type CanalInbox = "WHATSAPP" | "INSTAGRAM_DM" | "MESSENGER" | "INSTAGRAM_COMMENT" | "FACEBOOK_COMMENT";

/** BOT = responde el bot; HUMANO = la atiende una persona desde el panel. */
export type EstadoConversacion = "BOT" | "HUMANO";

/** SISTEMA: aviso interno del panel, no sale hacia el cliente (ADR-015). */
export type DireccionMensaje = "ENTRANTE" | "SALIENTE" | "SISTEMA";

/** SISTEMA: "El bot derivó la conversación…", "Volvió al bot por inactividad" (ADR-015). */
export type AutorMensaje = "CLIENTE" | "BOT" | "HUMANO" | "SISTEMA";

/** Resultado del envío por Meta de un saliente (ADR-015). */
export type EstadoEnvio = "ENVIADO" | "FALLIDO";

/** Fechas: `LocalDateTime` sin zona (hora del local), ej. "2026-12-02T21:30:00". */
export interface ConversacionInbox {
  id: number;
  canal: CanalInbox;
  /** WhatsApp: teléfono del cliente. Instagram/Messenger: IGSID/PSID. Comentarios: id del autor en Meta. */
  clienteId: string;
  clienteNombre: string | null;
  estado: EstadoConversacion;
  tomadaPorId: number | null;
  /** Username de quien la tomó. */
  tomadaPor: string | null;
  tomadaEn: string | null;
  ultimoMensaje: string | null;
  ultimoMensajeAutor: AutorMensaje | null;
  ultimoMensajeEn: string;
  noLeidos: number;
  /** Último mensaje del cliente (abre la ventana de 24 h de Meta en los chats privados). */
  ultimoMensajeClienteEn?: string | null;
  /**
   * Chat privado (WhatsApp, Instagram, Messenger) y pasaron más de 24 h desde el último mensaje
   * del cliente: Meta no acepta respuestas libres y el backend responde 409 (ADR-015/016).
   */
  fueraDeVentana?: boolean;
}

export interface MensajeInbox {
  id: number;
  conversacionId: number;
  direccion: DireccionMensaje;
  autor: AutorMensaje;
  texto: string;
  /** Username de quien respondió a mano (solo autor HUMANO). */
  usuario: string | null;
  creadoEn: string;
  /** Solo salientes: FALLIDO si Meta rechazó el envío. `null` en entrantes y de sistema. */
  estadoEnvio?: EstadoEnvio | null;
}

export interface PaginaInbox {
  contenido: ConversacionInbox[];
  pagina: number;
  tamanio: number;
  totalElementos: number;
  totalPaginas: number;
}

export interface MensajesInbox {
  /** En orden cronológico. */
  mensajes: MensajeInbox[];
  /** Hay mensajes más viejos para cargar con `antesDe`. */
  hayAnteriores: boolean;
}

export interface FiltrosInbox {
  estado?: EstadoConversacion;
  canal?: CanalInbox;
  /** Busca en nombre, teléfono/id del cliente y último mensaje. */
  q?: string;
  page?: number;
  size?: number;
}

export type TipoEventoInbox = "MENSAJE_NUEVO" | "CONVERSACION_ACTUALIZADA";

/** Evento de `/topic/inbox/{telefonoLocal}`. */
export interface EventoInbox {
  tipo: TipoEventoInbox;
  conversacion: ConversacionInbox;
  mensaje: MensajeInbox | null;
}

/** Largo máximo de una respuesta a mano (igual que el backend). */
export const MAX_TEXTO_RESPUESTA = 4096;

/** Ventana de Meta (WhatsApp, Instagram, Messenger) para mensajes libres desde el último mensaje del cliente. */
export const VENTANA_WHATSAPP_MS = 24 * 60 * 60 * 1000;
