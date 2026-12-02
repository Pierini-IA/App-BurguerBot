/**
 * Cliente WebSocket (STOMP sobre SockJS) para el inbox de conversaciones (ADR-013).
 *
 * Mismo endpoint `/ws` y misma autenticación que los pedidos (`pedidosSocket.ts`, ADR-009):
 * JWT en el CONNECT y suscripción a un único destino del local:
 *
 *   /topic/inbox/{telefonoLocal}   -> EventoInbox (MENSAJE_NUEVO | CONVERSACION_ACTUALIZADA)
 *
 * El backend solo acepta ese SUBSCRIBE de un ADMIN del mismo local o de un SUPERADMIN.
 */

import { Client, type IMessage, type IStompSocket } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { env } from "@/lib/config/env";
import { defaults } from "@/lib/config/defaults";
import type { EventoInbox } from "@/types/inbox";

export interface CrearInboxClientOpts {
  telefonoLocal: string;
  /** Devuelve el JWT vigente; se lee en cada (re)conexión. */
  getToken: () => string | null;
  onEvento: (evento: EventoInbox) => void;
  onConexionCambio?: (conectado: boolean) => void;
}

/** Crea (sin activar) un cliente STOMP suscripto al inbox del local. */
export function crearInboxClient(opts: CrearInboxClientOpts): Client {
  const { telefonoLocal, getToken, onEvento, onConexionCambio } = opts;

  const client = new Client({
    webSocketFactory: () => new SockJS(`${env.wsUrl}/ws`) as unknown as IStompSocket,
    reconnectDelay: defaults.websocketReconnectDelay,
    heartbeatIncoming: 10_000,
    heartbeatOutgoing: 10_000,
    beforeConnect: async () => {
      const token = getToken();
      if (!token) {
        await client.deactivate();
        return;
      }
      client.connectHeaders = { Authorization: `Bearer ${token}` };
    },
  });

  client.onConnect = () => {
    onConexionCambio?.(true);
    client.subscribe(`/topic/inbox/${telefonoLocal}`, (mensaje: IMessage) => {
      try {
        onEvento(JSON.parse(mensaje.body) as EventoInbox);
      } catch {
        /* payload inesperado: se ignora */
      }
    });
  };

  client.onWebSocketClose = () => onConexionCambio?.(false);
  client.onStompError = () => onConexionCambio?.(false);

  return client;
}
