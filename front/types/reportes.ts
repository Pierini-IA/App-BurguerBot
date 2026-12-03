/**
 * Tipos de los reportes avanzados (`/api/reportes/**`, plan PREMIUM).
 * Coinciden con lo que devuelve `ReportesService` en el backend. Los importes llegan
 * como `BigDecimal` (número en el JSON).
 */

/** `ReporteVentasDTO`: ventas agregadas de un día, semana o mes. */
export interface ReporteVentas {
  /** Día (`yyyy-MM-dd`). En semanales es el primer día del mes; en mensuales, el día 1 del mes. */
  fecha: string;
  /** Texto del backend ("MONDAY 2026-11-30", "Semana 2", "NOVEMBER"). */
  periodo: string;
  cantidadPedidos: number;
  totalVentas: number;
  promedioTicket: number;
}

/** Ítem de `GET /reportes/productos/top`. */
export interface ProductoTop {
  producto: string;
  cantidadVendida: number;
  /** Precio actual del producto × unidades (aproximado: no incluye extras). */
  totalVentas: number;
}

/** `GET /reportes/dashboard`: KPIs de un rango. */
export interface ReporteDashboard {
  /** Pedidos que cuentan como ingreso (todo estado salvo PENDIENTE y CANCELADO). */
  totalPedidos: number;
  totalVentas: number;
  promedioTicket: number;
  pedidosCancelados: number;
  /** "2026-11-01 a 2026-11-30" */
  periodo: string;
  local: string;
}

/** `GET /reportes/ventas/comparacion`: período 1 (actual) contra período 2 (anterior). */
export interface ReporteComparacion {
  periodo1: ReporteDashboard;
  periodo2: ReporteDashboard;
  /** "12.50%" (0% si el período 2 no tuvo ventas). */
  crecimientoVentas: string;
  diferenciaAbsoluta: number;
}

/** Rango de fechas inclusivo en `yyyy-MM-dd`. */
export interface RangoFechas {
  desde: string;
  hasta: string;
}

/** Propinas de un mozo en el rango (ADR-023). `mozo` null = cuentas cobradas antes de que se guardara. */
export interface PropinasMozo {
  mozo: string | null;
  totalPropinas: number;
  facturado: number;
  mesasCobradas: number;
  mesasConPropina: number;
  /** Promedio del % de propina sobre la cuenta, solo de las mesas que dejaron. */
  porcentajePromedio: number;
}

/** `GET /api/reportes/propinas` (ADR-023). */
export interface ReportePropinas {
  desde: string;
  hasta: string;
  totalPropinas: number;
  facturado: number;
  mesasCobradas: number;
  mesasConPropina: number;
  porcentajePromedio: number;
  porMozo: PropinasMozo[];
}
