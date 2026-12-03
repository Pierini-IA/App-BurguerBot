/**
 * API Service del salón (`/api/salon`, ADR-019): mesas con su cuenta abierta y las comandas
 * que el mozo manda a cocina. Roles MOZO y ADMIN.
 *
 * Cada envío a cocina es una comanda (un pedido con modalidad SALON); la cuenta de la mesa
 * es la suma de sus comandas abiertas.
 */

import { apiClient } from "./axios";
import type { EstadoPedido, FormaMesa } from "@/types/api";

export type EstadoMesa = "LIBRE" | "OCUPADA" | "CUENTA_PEDIDA";

export interface MesaSalon {
  id: number;
  numero: number;
  capacidad: number;
  estado: EstadoMesa;
  comensales: number | null;
  /** ISO datetime de cuando se abrió la mesa; `null` si está libre. */
  abiertaEn: string | null;
  /** Usuario que la abrió. */
  mozo: string | null;
  /** Suma de las comandas abiertas. */
  total: number;
  comandas: number;
  /** Comandas listas en cocina, esperando que alguien las lleve. */
  comandasListas: number;
  /** Mapa del salón (ADR-024): columna y fila; `null`/ausente = sin ubicar. */
  posX?: number | null;
  posY?: number | null;
  forma?: FormaMesa;
  sector?: string | null;
}

export interface ItemComanda {
  cantidad: number;
  producto: string;
  extras: string[];
  observaciones?: string | null;
  subtotal: number;
}

export interface ComandaSalon {
  id: number;
  estado: EstadoPedido;
  /** Nombre que el local le puso a ese estado. */
  estadoNombre: string;
  horaPedido: string;
  total: number;
  items: ItemComanda[];
}

export interface MesaDetalle extends MesaSalon {
  comandasDetalle: ComandaSalon[];
}

export interface NuevaComandaRequest {
  /** Obligatorio al abrir una mesa libre; opcional después (actualiza la cantidad). */
  comensales?: number;
  items: Array<{ productoId: number; cantidad: number; extrasIds: number[]; observaciones?: string }>;
  /** Id que genera el celular (ADR-024): si el reintento llega dos veces, el servidor no la duplica. */
  requestId?: string;
}

export interface CobroMesa {
  mesaId: number;
  numero: number;
  total: number;
  propina: number | null;
  /** El del pago más grande: es el que queda en las comandas. */
  medioPago: string;
  comandas: number;
  /** Pagos de la cuenta (ADR-023); uno solo si no se dividió. */
  pagos?: PagoCuenta[];
}

/** Una parte de la cuenta: medio de pago y monto. */
export interface PagoCuenta {
  medioPago: string;
  monto: number;
}

/**
 * Cuerpo de cobrar: un solo medio de pago, o la cuenta dividida en `pagos` que suman
 * exactamente el total (ADR-023). La propina es de la mesa entera.
 */
export type CobrarRequest = { medioPago: string; propina?: number } | { pagos: PagoCuenta[]; propina?: number };

type Opciones = { signal?: AbortSignal };

export const salonApi = {
  mesas: async ({ signal }: Opciones = {}): Promise<MesaSalon[]> => {
    const { data } = await apiClient.get<MesaSalon[]>("/salon/mesas", { signal });
    return data;
  },

  mesa: async (mesaId: number, { signal }: Opciones = {}): Promise<MesaDetalle> => {
    const { data } = await apiClient.get<MesaDetalle>(`/salon/mesas/${mesaId}`, { signal });
    return data;
  },

  /** Manda una comanda a cocina. Si la mesa estaba libre, la abre. */
  enviarComanda: async (mesaId: number, comanda: NuevaComandaRequest): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/comandas`, comanda);
    return data;
  },

  /** El mozo llevó a la mesa una comanda que estaba lista. */
  entregarComanda: async (mesaId: number, comandaId: number): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/comandas/${comandaId}/entregar`);
    return data;
  },

  pedirCuenta: async (mesaId: number): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/pedir-cuenta`);
    return data;
  },

  /** Cobra todas las comandas abiertas y libera la mesa. */
  cobrar: async (mesaId: number, cobro: CobrarRequest): Promise<CobroMesa> => {
    const { data } = await apiClient.post<CobroMesa>(`/salon/mesas/${mesaId}/cobrar`, cobro);
    return data;
  },

  /** Pasa la cuenta abierta a otra mesa libre. Devuelve la mesa destino. */
  mover: async (mesaId: number, destinoMesaId: number): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/mover`, { destinoMesaId });
    return data;
  },

  /** Suma a esta mesa la cuenta de otra mesa abierta, que queda libre (ADR-023). Devuelve esta mesa. */
  unir: async (mesaId: number, origenMesaId: number): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/unir`, { origenMesaId });
    return data;
  },

  /** Anula una comanda que la cocina todavía no empezó (PENDIENTE). 409 si ya la empezó. */
  cancelarComanda: async (mesaId: number, comandaId: number): Promise<MesaDetalle> => {
    const { data } = await apiClient.post<MesaDetalle>(`/salon/mesas/${mesaId}/comandas/${comandaId}/cancelar`);
    return data;
  },
};
