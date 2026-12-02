/**
 * Tipos del inbox de conversaciones (`/api/local/inbox`, ADR-013).
 * Coinciden con `com.dioburger.inbox.InboxDTO` del backend.
 */

/** Canal de Meta (enum `ChannelName` del backend). */
export type CanalInbox = "WHATSAPP" | "INSTAGRAM_COMMENT" | "FACEBOOK_COMMENT";

/** BOT = responde el bot; HUMANO = la atiende una persona desde el panel. */
export type EstadoConversacion = "BOT" | "HUMANO";

export type DireccionMensaje = "ENTRANTE" | "SALIENTE";

export type AutorMensaje = "CLIENTE" | "BOT" | "HUMANO";

/** Fechas: `LocalDateTime` sin zona (hora del local), ej. "2026-12-02T21:30:00". */
export interface ConversacionInbox {
  id: number;
  canal: CanalInbox;
  /** WhatsApp: teléfono del cliente. Comentarios: id del autor en Meta. */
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
