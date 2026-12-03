/**
 * Cliente WebSocket (STOMP sobre SockJS) del salón (ADR-019).
 *
 * Mismo endpoint `/ws` y misma autenticación que los pedidos (`pedidosSocket.ts`, ADR-009).
 * Un único destino por local:
 *
 *   /topic/pedidos/{telefonoLocal}/salon   -> { mesaId }  (algo cambió en esa mesa)
 *
 * El aviso no trae los datos: la pantalla vuelve a pedir las mesas.
 */

import { Client, type IStompSocket } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { env } from "@/lib/config/env";
import { defaults } from "@/lib/config/defaults";

export interface CrearSalonClientOpts {
  telefonoLocal: string;
  /** Devuelve el JWT vigente; se lee en cada (re)conexión. */
  getToken: () => string | null;
  onCambio: () => void;
  onConexionCambio?: (conectado: boolean) => void;
}

export function crearSalonClient(opts: CrearSalonClientOpts): Client {
  const { telefonoLocal, getToken, onCambio, onConexionCambio } = opts;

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
    client.subscribe(`/topic/pedidos/${telefonoLocal}/salon`, () => onCambio());
  };

  client.onWebSocketClose = () => onConexionCambio?.(false);
  client.onStompError = () => onConexionCambio?.(false);

  return client;
}
