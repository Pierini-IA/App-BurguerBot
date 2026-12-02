/**
 * Cookie de sesión para el proxy de Next.
 *
 * La sesión del front vive en localStorage (token + store de Zustand), que el
 * servidor no puede leer. Para que `middleware.ts` decida a qué ruta se puede entrar
 * antes de renderizar, al iniciar sesión se copia el mismo JWT a una cookie
 * first-party del dominio del front:
 * - `SameSite=Lax`: no viaja en requests cross-site (sin CSRF nuevo; además la
 *   API está en otro origen y sigue autenticando por header `Authorization`).
 * - `Secure` cuando el front corre por HTTPS.
 * - `Max-Age` igual al vencimiento del JWT, así no sobrevive al token.
 * No puede ser `HttpOnly` porque la escribe el cliente; no agrega exposición
 * respecto de hoy, ya que el mismo token está en localStorage.
 */

import { SESSION_COOKIE, decodeSessionToken } from "./route-access";

function secureAttr(): string {
  return typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
}

/** Guarda el JWT en la cookie de sesión (no hace nada fuera del navegador). */
export function setSessionCookie(token: string): void {
  if (typeof document === "undefined") return;
  const claims = decodeSessionToken(token);
  const maxAge = claims?.exp ? Math.max(0, claims.exp - Math.floor(Date.now() / 1000)) : 60 * 60 * 24;
  document.cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secureAttr()}`;
}

/** Borra la cookie de sesión. */
export function clearSessionCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secureAttr()}`;
}
