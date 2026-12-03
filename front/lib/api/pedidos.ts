/**
 * API Service para Pedidos.
 * Maneja operaciones de consulta y gestión de pedidos.
 */

import { apiClient } from "./axios";
import { Pedido, PedidoQueryParams } from "@/types/api";

/** Cuerpo de `POST /api/local/pedido` (PedidoDTO del backend). */
export interface NuevoPedidoRequest {
  requestId: string;
  cliente: { nombre: string; telefono: string };
  modalidad: "RETIRAR" | "DELIVERY";
  direccionEnvio?: string;
  medioPago: string;
  items: Array<{ productoId: number; cantidad: number; extrasIds: number[]; observaciones?: string }>;
}

export const pedidosApi = {
  /**
   * Lista pedidos del día actual.
   */
  getDelDia: async (telefonoLocal: string): Promise<Pedido[]> => {
    const { data } = await apiClient.get<Pedido[]>("/local/pedidos", {
      params: { telefonoLocal },
    });
    return data;
  },

  /**
   * Obtiene un pedido por ID.
   */
  getById: async (id: number, telefonoLocal: string): Promise<Pedido> => {
    const { data } = await apiClient.get<Pedido>(`/local/pedidos/${id}`, {
      params: { telefonoLocal },
    });
    return data;
  },

  /**
   * Crea un pedido desde el panel (`POST /api/local/pedido`, origen LOCAL). El total lo calcula
   * el servidor; el `requestId` hace idempotente el reintento del mismo envío.
   */
  crear: async (pedido: NuevoPedidoRequest, telefonoLocal?: string | null): Promise<Pedido> => {
    const { data } = await apiClient.post<Pedido>("/local/pedido", pedido, {
      params: telefonoLocal ? { telefonoLocal } : undefined,
    });
    return data;
  },

  /**
   * Genera (o devuelve, si ya existía) el link de Mercado Pago de un pedido con ese medio de
   * pago (`POST /api/local/pedidos/{id}/link-pago`, ADR-021). Para reintentar cuando el alta no
   * pudo crearlo; si Mercado Pago sigue fallando, rechaza con el motivo (422).
   */
  generarLinkPago: async (id: number, telefonoLocal?: string | null): Promise<string> => {
    const { data } = await apiClient.post<{ linkPago: string }>(`/local/pedidos/${id}/link-pago`, null, {
      params: telefonoLocal ? { telefonoLocal } : undefined,
    });
    return data.linkPago;
  },

  /**
   * Obtiene pedidos por rango de fechas.
   */
  getByRango: async (params: PedidoQueryParams): Promise<Pedido[]> => {
    const { data } = await apiClient.get<Pedido[]>("/local/pedidos/rango", {
      params,
    });
    return data;
  },
};
