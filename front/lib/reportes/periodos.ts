/**
 * Rangos de fechas y series para la pantalla de reportes. Módulo puro (sin React).
 * Las fechas viajan como `yyyy-MM-dd` en horario local (el backend las toma como días de Argentina).
 */

import { addDays, differenceInCalendarDays, format, parseISO, startOfMonth } from "date-fns";
import { es } from "date-fns/locale";
import type { RangoFechas, ReporteVentas } from "@/types/reportes";

export const MAX_DIAS_RANGO = 366;

export type PresetRango = "7d" | "30d" | "mes" | "90d" | "personalizado";

export const PRESETS: { id: Exclude<PresetRango, "personalizado">; label: string }[] = [
  { id: "7d", label: "7 días" },
  { id: "30d", label: "30 días" },
  { id: "mes", label: "Este mes" },
  { id: "90d", label: "90 días" },
];

export const isoDia = (d: Date) => format(d, "yyyy-MM-dd");

/** Rango de un preset, terminando hoy. */
export function rangoDePreset(preset: Exclude<PresetRango, "personalizado">, hoy = new Date()): RangoFechas {
  const hasta = isoDia(hoy);
  switch (preset) {
    case "7d":
      return { desde: isoDia(addDays(hoy, -6)), hasta };
    case "30d":
      return { desde: isoDia(addDays(hoy, -29)), hasta };
    case "90d":
      return { desde: isoDia(addDays(hoy, -89)), hasta };
    case "mes":
      return { desde: isoDia(startOfMonth(hoy)), hasta };
  }
}

/** Cantidad de días del rango (inclusivo). */
export const diasDelRango = ({ desde, hasta }: RangoFechas) =>
  differenceInCalendarDays(parseISO(hasta), parseISO(desde)) + 1;

/** Período anterior de igual duración, inmediatamente antes del rango. */
export function periodoAnterior(rango: RangoFechas): RangoFechas {
  const dias = diasDelRango(rango);
  const inicio = parseISO(rango.desde);
  return { desde: isoDia(addDays(inicio, -dias)), hasta: isoDia(addDays(inicio, -1)) };
}

/** Mensaje de error del rango, o `null` si es válido. */
export function validarRango(rango: RangoFechas): string | null {
  if (!rango.desde || !rango.hasta) return "Elegí las dos fechas.";
  if (rango.desde > rango.hasta) return "La fecha «desde» tiene que ser anterior o igual a «hasta».";
  if (diasDelRango(rango) > MAX_DIAS_RANGO) return "El rango puede tener como máximo un año.";
  return null;
}

/** "1 nov – 30 nov 2026" */
export function etiquetaRango({ desde, hasta }: RangoFechas): string {
  const d = parseISO(desde);
  const h = parseISO(hasta);
  const mismoAnio = d.getFullYear() === h.getFullYear();
  return `${format(d, mismoAnio ? "d MMM" : "d MMM yyyy", { locale: es })} – ${format(h, "d MMM yyyy", { locale: es })}`;
}

export interface PuntoDiario {
  /** `yyyy-MM-dd` del período actual. */
  fecha: string;
  /** Etiqueta corta del eje ("lun 3"). */
  etiqueta: string;
  /** Etiqueta larga para tooltip y tabla ("lunes 3 de noviembre"). */
  etiquetaLarga: string;
  ventas: number;
  pedidos: number;
  /** Mismo día relativo del período anterior. */
  fechaAnterior: string;
  ventasAnterior: number;
  pedidosAnterior: number;
}

/**
 * Serie diaria completa: el backend solo devuelve los días con ventas, así que se rellena con 0.
 * Cada día se alinea con el día equivalente (misma posición) del período anterior.
 */
export function serieDiaria(rango: RangoFechas, actual: ReporteVentas[], anterior: ReporteVentas[]): PuntoDiario[] {
  const porFecha = (lista: ReporteVentas[]) => new Map(lista.map((r) => [r.fecha, r]));
  const mapaActual = porFecha(actual);
  const mapaAnterior = porFecha(anterior);
  const previo = periodoAnterior(rango);
  const inicio = parseISO(rango.desde);
  const inicioPrevio = parseISO(previo.desde);

  return Array.from({ length: diasDelRango(rango) }, (_, i) => {
    const dia = addDays(inicio, i);
    const fecha = isoDia(dia);
    const fechaAnterior = isoDia(addDays(inicioPrevio, i));
    const a = mapaActual.get(fecha);
    const p = mapaAnterior.get(fechaAnterior);
    return {
      fecha,
      etiqueta: format(dia, "EEE d", { locale: es }),
      etiquetaLarga: format(dia, "EEEE d 'de' MMMM", { locale: es }),
      ventas: a?.totalVentas ?? 0,
      pedidos: a?.cantidadPedidos ?? 0,
      fechaAnterior,
      ventasAnterior: p?.totalVentas ?? 0,
      pedidosAnterior: p?.cantidadPedidos ?? 0,
    };
  });
}

export interface PuntoAgrupado {
  clave: string;
  etiqueta: string;
  etiquetaLarga: string;
  ventas: number;
  pedidos: number;
  ticket: number;
}

/** Los 12 meses del año, con 0 en los meses sin ventas. */
export function serieMensual(anio: number, datos: ReporteVentas[]): PuntoAgrupado[] {
  const porMes = new Map(datos.map((r) => [parseISO(r.fecha).getMonth(), r]));
  return Array.from({ length: 12 }, (_, mes) => {
    const d = new Date(anio, mes, 1);
    const r = porMes.get(mes);
    return {
      clave: isoDia(d),
      etiqueta: format(d, "MMM", { locale: es }),
      etiquetaLarga: format(d, "MMMM yyyy", { locale: es }),
      ventas: r?.totalVentas ?? 0,
      pedidos: r?.cantidadPedidos ?? 0,
      ticket: r?.promedioTicket ?? 0,
    };
  });
}

/** Semanas del mes que tuvieron ventas, en orden ("Semana 1" … "Semana 6"). */
export function serieSemanal(anio: number, mes: number, datos: ReporteVentas[]): PuntoAgrupado[] {
  const nombreMes = format(new Date(anio, mes - 1, 1), "MMMM", { locale: es });
  const numero = (r: ReporteVentas) => Number(r.periodo.replace(/\D+/g, "")) || 0;
  return [...datos]
    .sort((a, b) => numero(a) - numero(b))
    .map((r) => ({
      clave: r.periodo,
      etiqueta: `Sem. ${numero(r)}`,
      etiquetaLarga: `Semana ${numero(r)} de ${nombreMes}`,
      ventas: r.totalVentas,
      pedidos: r.cantidadPedidos,
      ticket: r.promedioTicket,
    }));
}

/** Variación porcentual redondeada; `null` si no hay base para comparar. */
export function variacion(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((actual - anterior) / anterior) * 1000) / 10;
}
