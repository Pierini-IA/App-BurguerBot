/**
 * Meses (`YYYY-MM`) y series de la pantalla de uso del canal (ADR-020). Módulo puro (sin React).
 * El mes "actual" es el de Argentina, igual que en el backend.
 */

import type { UsoDia, UsoTotales } from "@/types/uso";

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** Mes actual en Argentina (`YYYY-MM`). */
export function mesActual(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(ahora);
  const anio = partes.find((p) => p.type === "year")?.value ?? "1970";
  const mes = partes.find((p) => p.type === "month")?.value ?? "01";
  return `${anio}-${mes}`;
}

/** Suma (o resta) meses a un `YYYY-MM`. */
export function sumarMeses(mes: string, delta: number): string {
  const [a, m] = mes.split("-").map(Number);
  const total = a * 12 + (m - 1) + delta;
  const anio = Math.floor(total / 12);
  const nuevo = (total % 12) + 1;
  return `${anio}-${String(nuevo).padStart(2, "0")}`;
}

/** `true` si el texto es un `YYYY-MM` válido. */
export function esMesValido(mes: string | null | undefined): mes is string {
  if (!mes || !/^\d{4}-\d{2}$/.test(mes)) return false;
  const m = Number(mes.slice(5));
  return m >= 1 && m <= 12;
}

/** "diciembre de 2026". */
export function etiquetaMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${MESES[m - 1] ?? mes} de ${a}`;
}

/** "dic. 2026" para espacios chicos. */
export function etiquetaMesCorta(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${(MESES[m - 1] ?? "").slice(0, 3)}. ${a}`;
}

/** Punto del gráfico diario: el día del mes como etiqueta corta. */
export interface PuntoUso extends UsoDia {
  etiqueta: string;
  etiquetaLarga: string;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function serieUso(diario: UsoDia[]): PuntoUso[] {
  return diario.map((d) => {
    const [a, m, dia] = d.fecha.split("-").map(Number);
    const semana = DIAS[new Date(a, m - 1, dia).getDay()];
    return { ...d, etiqueta: String(dia), etiquetaLarga: `${semana} ${dia} de ${MESES[m - 1]}` };
  });
}

/** Pedidos del mes en total (bot + panel/mostrador + salón). */
export const pedidosTotales = (t: UsoTotales) => t.pedidosBot + t.pedidosManuales + t.pedidosSalon;

/** `true` si el mes no tuvo nada para mostrar. */
export function sinActividad(t: UsoTotales): boolean {
  return (
    t.conversaciones === 0 &&
    t.mensajesCliente === 0 &&
    t.mensajesBot === 0 &&
    t.mensajesPersona === 0 &&
    pedidosTotales(t) === 0 &&
    t.reservasBot === 0
  );
}
