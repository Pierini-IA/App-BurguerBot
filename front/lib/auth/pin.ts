/**
 * Reglas del teclado de PIN (ADR-023). Módulo puro: lo usan la pantalla `/login/pin`, el
 * formulario del admin y los tests.
 *
 * El PIN tiene de 4 a 6 números. El teclado manda solo al llegar a 6; con 4 o 5 se confirma con
 * "Entrar". No se manda solo antes porque el dispositivo no sabe de qué largo es el PIN de cada
 * mozo y un envío a destiempo cuenta como intento fallido.
 */

export const PIN_MIN = 4;
export const PIN_MAX = 6;

/** ¿Es un PIN con formato válido (de 4 a 6 números)? */
export function pinValido(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin);
}

/** Suma un dígito si todavía entra; cualquier otra cosa se ignora. */
export function agregarDigito(pin: string, digito: string): string {
  if (!/^\d$/.test(digito) || pin.length >= PIN_MAX) return pin;
  return pin + digito;
}

export function borrarDigito(pin: string): string {
  return pin.slice(0, -1);
}

/** ¿Hay que mandarlo ya (sin esperar a "Entrar")? */
export function debeEnviarse(pin: string): boolean {
  return pin.length === PIN_MAX;
}
