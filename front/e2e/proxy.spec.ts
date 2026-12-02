import { test, expect, type APIRequestContext } from "@playwright/test";
import { Rol } from "../types/usuario";
import { fakeJwt } from "./jwt";

/**
 * Redirecciones del middleware de Next (`middleware.ts`). Solo necesitan el dev server del
 * front, no el backend: el proxy responde el 307 antes de renderizar.
 */

const COOKIE = "platto_session";

async function destino(request: APIRequestContext, ruta: string, token?: string) {
  const res = await request.get(ruta, {
    maxRedirects: 0,
    headers: token ? { cookie: `${COOKIE}=${encodeURIComponent(token)}` } : {},
  });
  const location = res.headers()["location"];
  return {
    status: res.status(),
    path: location ? new URL(location, "http://x").pathname : null,
    setCookie: res.headers()["set-cookie"] ?? "",
  };
}

test.describe("proxy: rutas por rol en el servidor", () => {
  test("sin sesión, /admin/dashboard redirige a /login", async ({ request }) => {
    const r = await destino(request, "/admin/dashboard");
    expect(r.status).toBe(307);
    expect(r.path).toBe("/login");
  });

  test("cookie vencida redirige a /login y la borra", async ({ request }) => {
    const r = await destino(request, "/cocina", fakeJwt(Rol.COCINA, { exp: 1 }));
    expect(r.path).toBe("/login");
    expect(r.setCookie).toContain(`${COOKIE}=`);
  });

  for (const [rol, ruta, home] of [
    [Rol.COCINA, "/admin/productos", "/cocina"],
    [Rol.MOSTRADOR, "/admin/dashboard", "/mostrador"],
    [Rol.MOSTRADOR, "/cocina", "/mostrador"],
    [Rol.ADMIN, "/superadmin/usuarios", "/admin/dashboard"],
    [Rol.SUPERADMIN, "/cocina", "/superadmin"],
  ] as const) {
    test(`${rol} en ${ruta} vuelve a ${home}`, async ({ request }) => {
      const r = await destino(request, ruta, fakeJwt(rol));
      expect(r.status).toBe(307);
      expect(r.path).toBe(home);
    });
  }

  for (const [rol, ruta] of [
    [Rol.MOSTRADOR, "/mostrador"],
    [Rol.COCINA, "/mostrador"],
    [Rol.ADMIN, "/cocina"],
    [Rol.SUPERADMIN, "/admin/dashboard"],
  ] as const) {
    test(`${rol} puede pedir ${ruta}`, async ({ request }) => {
      const r = await destino(request, ruta, fakeJwt(rol));
      expect(r.status).toBe(200);
    });
  }
});
