/**
 * Proxy de Next 16 (antes `middleware.ts`): protege las rutas por rol en el
 * servidor, antes de mandar la página.
 *
 * Lee el JWT de la cookie `platto_session` (la setea el login, ver
 * `lib/auth/session-cookie.ts`) y aplica la matriz de `lib/auth/route-access.ts`:
 * sin sesión → /login; rol sin permiso → home de su rol.
 */

import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, resolveAccess } from "@/lib/auth/route-access";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const decision = resolveAccess(pathname, token);

  if (decision.action === "allow") return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = decision.to;
  url.search = "";
  const response = NextResponse.redirect(url);
  if (decision.clearSession) response.cookies.delete(SESSION_COOKIE);
  return response;
}

export const config = {
  matcher: ["/superadmin/:path*", "/admin/:path*", "/cocina/:path*", "/mostrador/:path*"],
};
