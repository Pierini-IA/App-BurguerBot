/**
 * API de reportes avanzados (`/api/reportes/**`).
 * Requiere la feature REPORTES_AVANZADOS (plan PREMIUM): si el plan no la incluye o está
 * vencido, el backend responde 402 (ver `esPlanSinReportes`).
 *
 * El `telefonoLocal` lo agrega el interceptor de `apiClient`; el backend igual lo fija
 * al local del usuario (ADR-001).
 */

import axios from "axios";
import { apiClient } from "./axios";
import type {
  ProductoTop,
  RangoFechas,
  ReporteComparacion,
  ReporteDashboard,
  ReportePropinas,
  ReporteVentas,
} from "@/types/reportes";

type Opciones = { signal?: AbortSignal };

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

const normalizarVentas = (r: ReporteVentas): ReporteVentas => ({
  ...r,
  cantidadPedidos: num(r.cantidadPedidos),
  totalVentas: num(r.totalVentas),
  promedioTicket: num(r.promedioTicket),
});

const normalizarDashboard = (d: ReporteDashboard): ReporteDashboard => ({
  ...d,
  totalPedidos: num(d.totalPedidos),
  totalVentas: num(d.totalVentas),
  promedioTicket: num(d.promedioTicket),
  pedidosCancelados: num(d.pedidosCancelados),
});

export const reportesApi = {
  /** Propinas del salón en el rango, en total y por mozo (ADR-023). */
  getPropinas: async ({ desde, hasta }: RangoFechas, { signal }: Opciones = {}): Promise<ReportePropinas> => {
    const { data } = await apiClient.get<ReportePropinas>("/reportes/propinas", { params: { desde, hasta }, signal });
    const porMozo = Array.isArray(data?.porMozo) ? data.porMozo : [];
    return {
      desde: data?.desde ?? desde,
      hasta: data?.hasta ?? hasta,
      totalPropinas: num(data?.totalPropinas),
      facturado: num(data?.facturado),
      mesasCobradas: num(data?.mesasCobradas),
      mesasConPropina: num(data?.mesasConPropina),
      porcentajePromedio: num(data?.porcentajePromedio),
      porMozo: porMozo.map((m) => ({
        mozo: m.mozo ?? null,
        totalPropinas: num(m.totalPropinas),
        facturado: num(m.facturado),
        mesasCobradas: num(m.mesasCobradas),
        mesasConPropina: num(m.mesasConPropina),
        porcentajePromedio: num(m.porcentajePromedio),
      })),
    };
  },

  /** KPIs del rango: ingresos, pedidos con ingreso, ticket promedio y cancelados. */
  getDashboard: async ({ desde, hasta }: RangoFechas, { signal }: Opciones = {}): Promise<ReporteDashboard> => {
    const { data } = await apiClient.get<ReporteDashboard>("/reportes/dashboard", {
      params: { fechaInicio: desde, fechaFin: hasta },
      signal,
    });
    return normalizarDashboard(data);
  },

  /** Ventas por día. Solo vienen los días con ventas (los huecos se completan en el front). */
  getVentasDiarias: async ({ desde, hasta }: RangoFechas, { signal }: Opciones = {}): Promise<ReporteVentas[]> => {
    const { data } = await apiClient.get<ReporteVentas[]>("/reportes/ventas/diarias", {
      params: { fechaInicio: desde, fechaFin: hasta },
      signal,
    });
    return data.map(normalizarVentas);
  },

  /** Ventas por semana del mes (`mes` 1-12). */
  getVentasSemanales: async (anio: number, mes: number, { signal }: Opciones = {}): Promise<ReporteVentas[]> => {
    const { data } = await apiClient.get<ReporteVentas[]>("/reportes/ventas/semanales", {
      params: { año: anio, mes },
      signal,
    });
    return data.map(normalizarVentas);
  },

  /** Ventas por mes del año. */
  getVentasMensuales: async (anio: number, { signal }: Opciones = {}): Promise<ReporteVentas[]> => {
    const { data } = await apiClient.get<ReporteVentas[]>("/reportes/ventas/mensuales", {
      params: { año: anio },
      signal,
    });
    return data.map(normalizarVentas);
  },

  /** Productos más vendidos (por unidades) en el rango. */
  getTopProductos: async (
    { desde, hasta }: RangoFechas,
    limit = 10,
    { signal }: Opciones = {}
  ): Promise<ProductoTop[]> => {
    const { data } = await apiClient.get<ProductoTop[]>("/reportes/productos/top", {
      params: { fechaInicio: desde, fechaFin: hasta, limit },
      signal,
    });
    return data.map((p) => ({ ...p, cantidadVendida: num(p.cantidadVendida), totalVentas: num(p.totalVentas) }));
  },

  /** Compara el rango `actual` contra `anterior`. */
  compararPeriodos: async (
    actual: RangoFechas,
    anterior: RangoFechas,
    { signal }: Opciones = {}
  ): Promise<ReporteComparacion> => {
    const { data } = await apiClient.get<ReporteComparacion>("/reportes/ventas/comparacion", {
      params: {
        periodo1Inicio: actual.desde,
        periodo1Fin: actual.hasta,
        periodo2Inicio: anterior.desde,
        periodo2Fin: anterior.hasta,
      },
      signal,
    });
    return {
      ...data,
      periodo1: normalizarDashboard(data.periodo1),
      periodo2: normalizarDashboard(data.periodo2),
      diferenciaAbsoluta: num(data.diferenciaAbsoluta),
    };
  },
};

/** `true` si el backend rechazó el pedido porque el plan no incluye reportes (o está vencido): HTTP 402. */
export function esPlanSinReportes(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 402;
}

/** `true` si la request se canceló (cambio de rango o desmontaje). */
export function esCancelacion(error: unknown): boolean {
  return axios.isCancel(error) || (axios.isAxiosError(error) && error.code === "ERR_CANCELED");
}
