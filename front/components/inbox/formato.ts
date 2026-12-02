import { VENTANA_WHATSAPP_MS, type CanalInbox, type ConversacionInbox, type EstadoConversacion } from "@/types/inbox";

/** Chats privados: el bot toma pedidos y aplica la ventana de 24 h de Meta (ADR-016). */
export const CANALES_CONVERSACIONALES: readonly CanalInbox[] = ["WHATSAPP", "INSTAGRAM_DM", "MESSENGER"];

export function esConversacional(canal: CanalInbox): boolean {
  return CANALES_CONVERSACIONALES.includes(canal);
}

/**
 * Chat privado fuera de la ventana de 24 h (ADR-015/016). Usa lo que calculó el backend y, si la
 * conversación quedó abierta en el panel, lo recalcula con la fecha del último mensaje del
 * cliente para no esperar a la próxima recarga.
 */
export function fueraDeVentana(
  c: Pick<ConversacionInbox, "canal" | "fueraDeVentana" | "ultimoMensajeClienteEn">,
  ahoraMs: number = Date.now()
): boolean {
  if (!esConversacional(c.canal)) return false;
  if (c.fueraDeVentana) return true;
  if (!c.ultimoMensajeClienteEn) return false;
  const ultimo = new Date(c.ultimoMensajeClienteEn).getTime();
  return !Number.isNaN(ultimo) && ahoraMs - ultimo > VENTANA_WHATSAPP_MS;
}

export const ETIQUETA_CANAL: Record<CanalInbox, string> = {
  WHATSAPP: "WhatsApp",
  INSTAGRAM_DM: "Instagram Direct",
  MESSENGER: "Messenger",
  INSTAGRAM_COMMENT: "Comentario de Instagram",
  FACEBOOK_COMMENT: "Comentario de Facebook",
};

/** Nombre corto del canal para los avisos ("WhatsApp no deja responderle…"). */
export const NOMBRE_CANAL: Record<CanalInbox, string> = {
  WHATSAPP: "WhatsApp",
  INSTAGRAM_DM: "Instagram",
  MESSENGER: "Messenger",
  INSTAGRAM_COMMENT: "Instagram",
  FACEBOOK_COMMENT: "Facebook",
};

export const ETIQUETA_ESTADO: Record<EstadoConversacion, string> = {
  BOT: "Bot",
  HUMANO: "Atendida",
};

/** Nombre visible del cliente: el que informó Meta o, si no hay, su teléfono / id. */
export function nombreCliente(c: Pick<ConversacionInbox, "clienteNombre" | "clienteId">): string {
  return c.clienteNombre?.trim() || c.clienteId;
}

/** Iniciales para el avatar ("Ana Pérez" → "AP"). */
export function iniciales(nombre: string): string {
  const partes = nombre
    .replace(/[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

/** "recién", "hace 5 min", "hace 3 h", "ayer", "hace 4 días" o la fecha corta. */
export function horaRelativa(iso: string | null | undefined, ahoraMs: number = Date.now()): string {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const min = Math.max(0, Math.round((ahoraMs - fecha.getTime()) / 60_000));
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias === 1) return "ayer";
  if (dias < 7) return `hace ${dias} días`;
  return fecha.toLocaleDateString("es-AR", { day: "numeric", month: "short" });
}

/** Fecha y hora completas para el `title` / `dateTime` de un mensaje. */
export function fechaHoraCompleta(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return fecha.toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" });
}

/** Hora `HH:mm` de un mensaje. */
export function horaMensaje(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** Orden del listado: el último mensaje más reciente primero. */
export function ordenarConversaciones(lista: ConversacionInbox[]): ConversacionInbox[] {
  return [...lista].sort((a, b) => {
    const diferencia = new Date(b.ultimoMensajeEn).getTime() - new Date(a.ultimoMensajeEn).getTime();
    return diferencia !== 0 ? diferencia : b.id - a.id;
  });
}
