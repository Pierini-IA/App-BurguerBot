/**
 * API del inbox de conversaciones (`/api/local/inbox`, ADR-013).
 *
 * Solo ADMIN y SUPERADMIN; requiere `BOT_WHATSAPP` en el plan (402). El local sale del JWT
 * (ADR-001): `telefonoLocal` es opcional y solo lo usa el SUPERADMIN.
 */

import { apiClient } from "./axios";
import type {
  ConversacionInbox,
  FiltrosInbox,
  MensajeInbox,
  MensajesInbox,
  PaginaInbox,
} from "@/types/inbox";

export const inboxApi = {
  /** Conversaciones del local, la más reciente primero. */
  listar: async (filtros: FiltrosInbox = {}, telefonoLocal?: string): Promise<PaginaInbox> => {
    const { data } = await apiClient.get<PaginaInbox>("/local/inbox", {
      params: {
        estado: filtros.estado,
        canal: filtros.canal,
        q: filtros.q?.trim() || undefined,
        page: filtros.page ?? 0,
        size: filtros.size ?? 30,
        telefonoLocal,
      },
    });
    return data;
  },

  obtener: async (id: number, telefonoLocal?: string): Promise<ConversacionInbox> => {
    const { data } = await apiClient.get<ConversacionInbox>(`/local/inbox/${id}`, { params: { telefonoLocal } });
    return data;
  },

  /** Mensajes en orden cronológico; `antesDe` (id de mensaje) trae los anteriores. */
  mensajes: async (
    id: number,
    opts: { antesDe?: number; limite?: number } = {},
    telefonoLocal?: string
  ): Promise<MensajesInbox> => {
    const { data } = await apiClient.get<MensajesInbox>(`/local/inbox/${id}/mensajes`, {
      params: { antesDe: opts.antesDe, limite: opts.limite ?? 50, telefonoLocal },
    });
    return data;
  },

  /** Pone en cero los no leídos. */
  marcarLeida: async (id: number, telefonoLocal?: string): Promise<ConversacionInbox> => {
    const { data } = await apiClient.post<ConversacionInbox>(`/local/inbox/${id}/leer`, null, {
      params: { telefonoLocal },
    });
    return data;
  },

  /** Toma la conversación: el bot deja de responder en ella (409 si la atiende otra persona). */
  tomar: async (id: number, telefonoLocal?: string): Promise<ConversacionInbox> => {
    const { data } = await apiClient.post<ConversacionInbox>(`/local/inbox/${id}/tomar`, null, {
      params: { telefonoLocal },
    });
    return data;
  },

  /** Devuelve la conversación al bot. */
  devolver: async (id: number, telefonoLocal?: string): Promise<ConversacionInbox> => {
    const { data } = await apiClient.post<ConversacionInbox>(`/local/inbox/${id}/devolver`, null, {
      params: { telefonoLocal },
    });
    return data;
  },

  /** Responde a mano por el canal (409 si no la tomaste vos). */
  responder: async (id: number, texto: string, telefonoLocal?: string): Promise<MensajeInbox> => {
    const { data } = await apiClient.post<MensajeInbox>(
      `/local/inbox/${id}/responder`,
      { texto },
      { params: { telefonoLocal } }
    );
    return data;
  },
};
