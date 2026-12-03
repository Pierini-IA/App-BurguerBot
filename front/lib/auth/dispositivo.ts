/**
 * Local "vinculado" a este dispositivo para el ingreso con PIN (ADR-023).
 *
 * El celular o la tablet del salón la comparten varios mozos. La primera vez alguien del local
 * entra con usuario y contraseña y el dispositivo queda vinculado a ese local: desde ahí cada
 * mozo entra solo con su PIN (`/login/pin`). Se guarda en localStorage. El teléfono del local es
 * público (es el del menú); el `token` lo firma el backend al vincular y sirve para que los PIN
 * errados se cuenten por dispositivo: así nadie de afuera puede bloquear el PIN de todo el local.
 * No da acceso a nada por sí solo.
 */

const CLAVE = "platto_local_dispositivo";

export interface LocalDispositivo {
  telefonoLocal: string;
  nombreLocal: string | null;
  /** Token del dispositivo que dio el backend; `null` si se vinculó antes de que existiera. */
  token: string | null;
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
      token: typeof valor.token === "string" && valor.token.trim() ? valor.token : null,
    };
  } catch {
    return null;
  }
}

/**
 * Vincula el dispositivo al local de quien acaba de entrar. Sin teléfono (SUPERADMIN) no hace nada.
 * Si la respuesta no trae token y es el mismo local, conserva el que ya tenía.
 */
export function guardarLocalDispositivo(
  telefonoLocal: string | null | undefined,
  nombreLocal?: string | null,
  token?: string | null
): void {
  if (!telefonoLocal) return;
  try {
    const anterior = leerLocalDispositivo();
    const tokenFinal = token || (anterior?.telefonoLocal === telefonoLocal ? anterior.token : null);
    localStorage.setItem(CLAVE, JSON.stringify({ telefonoLocal, nombreLocal: nombreLocal ?? null, token: tokenFinal }));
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
