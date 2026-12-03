/**
 * Lógica pura de la caja (ADR-022): leer montos escritos a mano, la diferencia del arqueo y los
 * textos de la pantalla. Las cuentas reales las hace el servidor; acá solo se anticipa la
 * diferencia mientras se escribe el contado.
 */

import type { Caja, MedioPagoCaja, VentaPorMedio } from "@/lib/api/caja";

export const CONCEPTO_MAX = 200;
export const OBSERVACIONES_MAX = 500;

export const ETIQUETA_MEDIO: Record<MedioPagoCaja, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  TARJETA_DEBITO: "Tarjeta de débito",
  TARJETA_CREDITO: "Tarjeta de crédito",
  QR: "QR",
  MERCADO_PAGO: "Mercado Pago",
};

export function etiquetaMedio(medio: string): string {
  return ETIQUETA_MEDIO[medio as MedioPagoCaja] ?? medio;
}

export const AYUDA_ESPERADO =
  "Lo que tendría que haber en la caja: el monto con que se abrió, más las ventas en efectivo, más los ingresos, menos los egresos. Las propinas no entran.";

export const AYUDA_DIFERENCIA =
  "Efectivo contado menos efectivo esperado. Si es negativa falta plata (faltante); si es positiva sobra (sobrante).";

export const AYUDA_VENTAS =
  "Pedidos no cancelados del turno: las mesas cuentan cuando se cobran; delivery y retiro, cuando se registran.";

/**
 * Lee un monto escrito a mano ("1.500", "1500,50", "$ 1.500,50"). Vacío = 0; `null` si no es
 * un número válido ≥ 0. Misma regla que la propina del mozo.
 */
export function leerMonto(texto: string): number | null {
  const limpio = texto.trim().replace(/\$/g, "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpio) return 0;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** Monto obligatorio: `null` si está vacío o es inválido. */
export function leerMontoObligatorio(texto: string): number | null {
  return texto.trim() ? leerMonto(texto) : null;
}

/** Redondeo a centavos para que 0,1 + 0,2 no dé una diferencia fantasma. */
export function centavos(n: number): number {
  return Math.round(n * 100) / 100;
}

export type TipoDiferencia = "faltante" | "sobrante" | "coincide";

export function tipoDiferencia(diferencia: number): TipoDiferencia {
  const d = centavos(diferencia);
  if (d < 0) return "faltante";
  if (d > 0) return "sobrante";
  return "coincide";
}

/** Diferencia del arqueo mientras se escribe el contado; `null` si el contado no es válido. */
export function diferenciaDe(efectivoEsperado: number, contado: number | null): number | null {
  return contado == null ? null : centavos(contado - efectivoEsperado);
}

export const TEXTO_DIFERENCIA: Record<TipoDiferencia, string> = {
  faltante: "Faltante",
  sobrante: "Sobrante",
  coincide: "Coincide",
};

/** Medios con ventas, en el orden del servidor; si no hubo ventas, solo efectivo. */
export function mediosConVentas(ventas: VentaPorMedio[]): VentaPorMedio[] {
  const con = ventas.filter((v) => Number(v.cantidad) > 0 || Number(v.total) !== 0);
  if (con.length) return con;
  return ventas.filter((v) => v.medioPago === "EFECTIVO");
}

/** Ventas en efectivo del turno. */
export function ventasEfectivo(caja: Pick<Caja, "ventasPorMedio">): number {
  return Number(caja.ventasPorMedio.find((v) => v.medioPago === "EFECTIVO")?.total ?? 0);
}

const PESOS_ENTEROS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const PESOS_CENTAVOS = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$ 1.500" o "$ 1.500,50": con centavos solo si los hay. Recibe el valor absoluto o con signo. */
export function pesos(n: number | null | undefined): string {
  const v = centavos(Number(n ?? 0));
  return Number.isInteger(v) ? PESOS_ENTEROS.format(v) : PESOS_CENTAVOS.format(v);
}

/** "Faltante $ 500" / "Sobrante $ 100" / "Coincide": nunca solo color. */
export function textoDiferencia(diferencia: number): string {
  const tipo = tipoDiferencia(diferencia);
  return tipo === "coincide" ? TEXTO_DIFERENCIA.coincide : `${TEXTO_DIFERENCIA[tipo]} ${pesos(Math.abs(diferencia))}`;
}

/** "3/12 19:05" de un ISO datetime, en 24 h. */
export function fechaHoraCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const fecha = d.toLocaleDateString("es-AR", { day: "numeric", month: "numeric" });
  const hora = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${fecha} ${hora}`;
}
