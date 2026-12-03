/**
 * Autorización de rutas por rol. Módulo puro (sin React, sin `window`): lo usan
 * el proxy de Next (`middleware.ts`, en el servidor), los guards de cliente, el login
 * y el sidebar, así la matriz de acceso vive en un solo lugar.
 *
 * El proxy solo decide a qué pantalla se puede entrar; la seguridad real sigue
 * siendo el backend, que valida firma y rol del JWT en cada request.
 */

import { Rol } from "@/types/usuario";

/** Nombre de la cookie con el JWT que lee el proxy (ver `lib/auth/session-cookie.ts`). */
export const SESSION_COOKIE = "platto_session";

/** Ruta de login (sin sesión o sesión vencida/ilegible). */
export const LOGIN_PATH = "/login";

/**
 * Matriz de acceso: prefijo de ruta → roles que pueden entrar.
 * - SUPERADMIN entra al panel de admin porque el backend se lo permite (`/api/admin/**`).
 * - COCINA entra a mostrador porque ya lo hacía antes de existir el rol MOSTRADOR.
 * - MOSTRADOR no entra a cocina ni al panel admin (ADR-004).
 * - MOZO solo entra al salón (`/mozo`, ADR-019); el ADMIN también, para tomar mesas o mirar.
 */
export const ROUTE_ROLES = {
  "/superadmin": [Rol.SUPERADMIN],
  "/admin": [Rol.ADMIN, Rol.SUPERADMIN],
  "/cocina": [Rol.COCINA, Rol.ADMIN],
  "/mostrador": [Rol.MOSTRADOR, Rol.ADMIN, Rol.COCINA],
  "/mozo": [Rol.MOZO, Rol.ADMIN],
} as const satisfies Record<string, readonly Rol[]>;

export type ProtectedPrefix = keyof typeof ROUTE_ROLES;

/** Pantalla de inicio de cada rol (a donde va después del login o si no tiene permiso). */
export const HOME_BY_ROLE: Readonly<Record<Rol, string>> = {
  [Rol.SUPERADMIN]: "/superadmin",
  [Rol.ADMIN]: "/admin/dashboard",
  [Rol.COCINA]: "/cocina",
  [Rol.MOSTRADOR]: "/mostrador",
  [Rol.MOZO]: "/mozo",
};

const ROLES = new Set<string>(Object.values(Rol));

export function isRol(value: unknown): value is Rol {
  return typeof value === "string" && ROLES.has(value);
}

/** Home del rol; para un rol desconocido, el login. */
export function homeForRole(rol: Rol | string | null | undefined): string {
  return isRol(rol) ? HOME_BY_ROLE[rol] : LOGIN_PATH;
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** Roles permitidos para la ruta, o `null` si la ruta no está protegida. */
export function rolesForPath(pathname: string): readonly Rol[] | null {
  const prefix = (Object.keys(ROUTE_ROLES) as ProtectedPrefix[]).find((p) => matchesPrefix(pathname, p));
  return prefix ? ROUTE_ROLES[prefix] : null;
}

/** ¿El rol puede entrar a la ruta? Las rutas no protegidas se permiten siempre. */
export function canAccess(pathname: string, rol: Rol | null | undefined): boolean {
  const roles = rolesForPath(pathname);
  if (!roles) return true;
  return !!rol && (roles as readonly Rol[]).includes(rol);
}

/** Datos del JWT que le importan al proxy. */
export interface SessionClaims {
  rol: Rol;
  /** Vencimiento en segundos epoch (claim `exp`), si viene. */
  exp?: number;
}

function base64UrlDecode(segment: string): string {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Lee rol y vencimiento del payload del JWT **sin verificar la firma** (el secreto
 * vive solo en el backend). Alcanza para rutear: una cookie falsificada solo abre
 * el cascarón de la pantalla, sin datos, porque toda la API exige un JWT válido.
 *
 * El backend guarda las authorities en el claim `roles`, serializadas como
 * `[{ "authority": "ROLE_ADMIN" }]`; también se aceptan strings sueltos y `rol`.
 *
 * @returns los claims, o `null` si el token no se puede leer o no trae un rol conocido.
 */
export function decodeSessionToken(token: string | null | undefined): SessionClaims | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlDecode(parts[1]));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;
  const claims = payload as Record<string, unknown>;

  const candidatos: unknown[] = [];
  const roles = claims.roles ?? claims.authorities;
  if (Array.isArray(roles)) candidatos.push(...roles);
  else if (roles !== undefined) candidatos.push(roles);
  if (claims.rol !== undefined) candidatos.push(claims.rol);

  const rol = candidatos
    .map((c) => (c && typeof c === "object" ? (c as Record<string, unknown>).authority : c))
    .find(isRol);
  if (!rol) return null;

  const exp = typeof claims.exp === "number" ? claims.exp : undefined;
  return { rol, exp };
}

/** ¿El token ya venció? (con un margen para el desfasaje de relojes). */
export function isExpired(claims: SessionClaims, nowMs: number = Date.now(), skewSeconds = 30): boolean {
  return claims.exp !== undefined && claims.exp + skewSeconds <= Math.floor(nowMs / 1000);
}

export type AccessDecision =
  | { action: "allow" }
  | { action: "redirect"; to: string; clearSession?: boolean };

/**
 * Decide qué hacer con un request a `pathname` según el JWT de la cookie:
 * - ruta no protegida → pasa;
 * - sin sesión, sesión ilegible o vencida → login (y se borra la cookie si había);
 * - rol sin permiso → home de su rol.
 */
export function resolveAccess(pathname: string, token: string | null | undefined, nowMs: number = Date.now()): AccessDecision {
  const roles = rolesForPath(pathname);
  if (!roles) return { action: "allow" };

  const claims = decodeSessionToken(token);
  if (!claims || isExpired(claims, nowMs)) {
    return { action: "redirect", to: LOGIN_PATH, clearSession: !!token };
  }
  if (!(roles as readonly Rol[]).includes(claims.rol)) {
    return { action: "redirect", to: homeForRole(claims.rol) };
  }
  return { action: "allow" };
}
