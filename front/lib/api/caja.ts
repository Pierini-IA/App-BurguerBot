/**
 * API Service de la caja (`/api/caja`, ADR-022): abrir el turno con un monto inicial, cargar
 * ingresos y egresos de efectivo y cerrar contando el efectivo. Roles ADMIN y MOSTRADOR; el
 * historial y el detalle por id son solo del ADMIN.
 *
 * Las ventas no se cargan acá: el backend las calcula con los pedidos del turno.
 */

import { apiClient } from "./axios";

export type MedioPagoCaja = "EFECTIVO" | "TRANSFERENCIA" | "TARJETA_DEBITO" | "TARJETA_CREDITO" | "QR" | "MERCADO_PAGO";
export type TipoMovimiento = "INGRESO" | "EGRESO";

export interface VentaPorMedio {
  medioPago: MedioPagoCaja | string;
  cantidad: number;
  total: number;
}

export interface MovimientoCaja {
  id: number;
  tipo: TipoMovimiento;
  monto: number;
  concepto: string;
  /** ISO datetime. */
  creadoEn: string;
  creadoPor: string;
}

export interface Caja {
  id: number;
  abierta: boolean;
  abiertaEn: string;
  abiertaPor: string;
  montoInicial: number;
  cerradaEn: string | null;
  cerradaPor: string | null;
  efectivoContado: number | null;
  /** Contado − esperado: negativo = faltante, positivo = sobrante. `null` si está abierta. */
  diferencia: number | null;
  observaciones: string | null;
  /** Los cinco medios de pago, aunque no tengan ventas. */
  ventasPorMedio: VentaPorMedio[];
  /** Suma de los pedidos del turno, sin propinas. */
  totalVentas: number;
  propinas: number;
  ingresos: number;
  egresos: number;
  /** Monto inicial + ventas en efectivo + ingresos − egresos. */
  efectivoEsperado: number;
  /** Cantidad de pedidos del turno. */
  pedidos: number;
  /** No viaja en el historial. */
  movimientos?: MovimientoCaja[];
}

type Opciones = { signal?: AbortSignal };

/** `true` si la respuesta trae una caja (y no un 204 vacío). */
function esCaja(data: unknown): data is Caja {
  return !!data && typeof data === "object" && !Array.isArray(data) && "id" in data;
}

export const cajaApi = {
  /** La caja abierta con el resumen en vivo, o `null` si no hay ninguna abierta (204). */
  actual: async ({ signal }: Opciones = {}): Promise<Caja | null> => {
    const { data, status } = await apiClient.get<Caja | "">("/caja/actual", { signal });
    return status === 204 || !esCaja(data) ? null : data;
  },

  abrir: async (montoInicial: number): Promise<Caja> => {
    const { data } = await apiClient.post<Caja>("/caja/abrir", { montoInicial });
    return data;
  },

  /** Registra un ingreso o egreso de efectivo; devuelve la caja actualizada. */
  registrarMovimiento: async (movimiento: { tipo: TipoMovimiento; monto: number; concepto: string }): Promise<Caja> => {
    const { data } = await apiClient.post<Caja>("/caja/movimientos", movimiento);
    return data;
  },

  /** Cierra la caja con el efectivo contado; devuelve el resumen final. */
  cerrar: async (cierre: { efectivoContado: number; observaciones?: string }): Promise<Caja> => {
    const { data } = await apiClient.post<Caja>("/caja/cerrar", cierre);
    return data;
  },

  /** Cajas cerradas (solo ADMIN). Fechas `yyyy-MM-dd`; sin fechas, los últimos 30 días. */
  historial: async (rango: { desde?: string; hasta?: string } = {}, { signal }: Opciones = {}): Promise<Caja[]> => {
    const { data } = await apiClient.get<Caja[]>("/caja/historial", { params: rango, signal });
    return Array.isArray(data) ? data : [];
  },

  /** Una caja con sus movimientos (solo ADMIN). */
  detalle: async (id: number, { signal }: Opciones = {}): Promise<Caja> => {
    const { data } = await apiClient.get<Caja>(`/caja/${id}`, { signal });
    return data;
  },
};
