/**
 * Local "vinculado" a este dispositivo para el ingreso con PIN (ADR-023).
 *
 * El celular o la tablet del salón la comparten varios mozos. La primera vez alguien del local
 * entra con usuario y contraseña y el dispositivo queda vinculado a ese local: desde ahí cada
 * mozo entra solo con su PIN (`/login/pin`). Se guarda en localStorage y no tiene nada secreto:
 * el teléfono del local es público (es el del menú).
 */

const CLAVE = "platto_local_dispositivo";

export interface LocalDispositivo {
  telefonoLocal: string;
  nombreLocal: string | null;
}

/** El local vinculado, o `null` si el dispositivo todavía no se vinculó (o no hay localStorage). */
export function leerLocalDispositivo(): LocalDispositivo | null {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (!crudo) return null;
    const valor = JSON.parse(crudo) as Partial<LocalDispositivo> | null;
    if (!valor || typeof valor.telefonoLocal !== "string" || !valor.telefonoLocal.trim()) return null;
    return {
      telefonoLocal: valor.telefonoLocal,
      nombreLocal: typeof valor.nombreLocal === "string" && valor.nombreLocal.trim() ? valor.nombreLocal : null,
    };
  } catch {
    return null;
  }
}

/** Vincula el dispositivo al local de quien acaba de entrar. Sin teléfono (SUPERADMIN) no hace nada. */
export function guardarLocalDispositivo(telefonoLocal: string | null | undefined, nombreLocal?: string | null): void {
  if (!telefonoLocal) return;
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ telefonoLocal, nombreLocal: nombreLocal ?? null }));
  } catch {
    // Sin localStorage (modo privado): el PIN no se puede usar en este dispositivo, nada más.
  }
}

export function olvidarLocalDispositivo(): void {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    // nada que hacer
  }
}
