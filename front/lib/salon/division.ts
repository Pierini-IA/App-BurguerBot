/**
 * Cuenta dividida (ADR-023): se divide por monto, no por ítem. Lógica pura del diálogo de cobro.
 *
 * Los montos se manejan en centavos para no arrastrar errores de punto flotante: en partes
 * iguales todas las partes valen lo mismo y la última absorbe el redondeo.
 */

export const PARTES_MIN = 2;
export const PARTES_MAX = 10;

/** Una parte de la cuenta mientras se arma: el monto es el texto que escribió el mozo. */
export interface ParteCuenta {
  clave: string;
  medioPago: string;
  monto: string;
}

const aCentavos = (pesos: number) => Math.round(pesos * 100);
const aPesos = (centavos: number) => centavos / 100;

/**
 * Divide `total` en `partes` iguales. Las primeras se redondean a pesos enteros (es lo que se
 * cobra en la mesa) y la última absorbe la diferencia, así la suma da exacto el total.
 */
export function dividirEnPartes(total: number, partes: number): number[] {
  const n = Math.min(PARTES_MAX, Math.max(PARTES_MIN, Math.floor(partes)));
  const totalCentavos = aCentavos(total);
  const parte = Math.floor(totalCentavos / n / 100) * 100;
  const montos = Array.from({ length: n - 1 }, () => parte);
  montos.push(totalCentavos - parte * (n - 1));
  return montos.map(aPesos);
}

/**
 * Lo que falta asignar (positivo) o lo que sobra (negativo) entre el total y los montos.
 * `null` si algún monto no se puede leer.
 */
export function diferencia(total: number, montos: Array<number | null>): number | null {
  if (montos.some((m) => m == null)) return null;
  const asignado = montos.reduce<number>((s, m) => s + aCentavos(m ?? 0), 0);
  return aPesos(aCentavos(total) - asignado);
}

/** ¿Se puede confirmar? Todas las partes con monto mayor a cero y la suma exacta. */
export function divisionCompleta(total: number, montos: Array<number | null>): boolean {
  return montos.length >= 1 && montos.every((m) => m != null && m > 0) && diferencia(total, montos) === 0;
}

/** Monto para mostrar en un campo editable: "1500" o "1500,50" (sin separador de miles). */
export function montoEditable(monto: number): string {
  const centavos = aCentavos(monto);
  return centavos % 100 === 0 ? String(centavos / 100) : (centavos / 100).toFixed(2).replace(".", ",");
}
