/**
 * Conexión del local con Mercado Pago (`/api/local/mercado-pago`, ADR-021). Solo ADMIN y
 * SUPERADMIN. El access token viaja solo al guardar: el GET devuelve `conectado` y los últimos 4.
 */

import { apiClient } from "./axios";

export interface ConexionMercadoPago {
  /** Hay un access token guardado. */
  conectado: boolean;
  /** El bot ofrece Mercado Pago (conectado y prendido). */
  activo: boolean;
  /** Últimos 4 caracteres del token, para reconocerlo. */
  tokenUltimos4: string | null;
  /** Hay clave secreta para validar la firma de los webhooks. */
  webhookSecretConfigurado: boolean;
}

/** PUT parcial: lo que no se manda (o va vacío) no cambia. */
export interface GuardarMercadoPago {
  accessToken?: string;
  webhookSecret?: string;
  activo?: boolean;
}

const DESCONECTADO: ConexionMercadoPago = {
  conectado: false,
  activo: false,
  tokenUltimos4: null,
  webhookSecretConfigurado: false,
};

/** Normaliza la respuesta: cualquier cosa rara cuenta como "no conectado". */
function normalizar(d: unknown): ConexionMercadoPago {
  if (!d || typeof d !== "object" || Array.isArray(d)) return DESCONECTADO;
  const c = d as Partial<ConexionMercadoPago>;
  return {
    conectado: c.conectado === true,
    activo: c.activo === true,
    tokenUltimos4: typeof c.tokenUltimos4 === "string" ? c.tokenUltimos4 : null,
    webhookSecretConfigurado: c.webhookSecretConfigurado === true,
  };
}

export const mercadoPagoApi = {
  get: async (opciones: { signal?: AbortSignal } = {}): Promise<ConexionMercadoPago> => {
    const { data } = await apiClient.get("/local/mercado-pago", { signal: opciones.signal });
    return normalizar(data);
  },

  /**
   * ¿El local puede cobrar con Mercado Pago? (`GET /local/mercado-pago/disponible`). Lo usa el
   * alta manual de pedidos, también desde el mostrador: no trae datos de la cuenta. Ante
   * cualquier respuesta rara devuelve `false` (no se ofrece Mercado Pago).
   */
  disponible: async (
    telefonoLocal?: string | null,
    opciones: { signal?: AbortSignal } = {}
  ): Promise<boolean> => {
    const { data } = await apiClient.get("/local/mercado-pago/disponible", {
      params: telefonoLocal ? { telefonoLocal } : undefined,
      signal: opciones.signal,
    });
    return !!data && typeof data === "object" && (data as { activo?: unknown }).activo === true;
  },

  guardar: async (cambios: GuardarMercadoPago): Promise<ConexionMercadoPago> => {
    const { data } = await apiClient.put("/local/mercado-pago", cambios);
    return normalizar(data);
  },

  desconectar: async (): Promise<ConexionMercadoPago> => {
    const { data } = await apiClient.delete("/local/mercado-pago");
    return normalizar(data);
  },
};
