import { test, expect } from "@playwright/test";
import {
  canAccess,
  decodeSessionToken,
  homeForRole,
  resolveAccess,
  rolesForPath,
} from "../lib/auth/route-access";
import { Rol } from "../types/usuario";
import { fakeJwt } from "./jwt";

/**
 * Tests unitarios de la matriz de rutas por rol (`lib/auth/route-access.ts`).
 * No usan navegador ni backend: corren con `npx playwright test route-access`.
 */

const TODOS = [Rol.SUPERADMIN, Rol.ADMIN, Rol.COCINA, Rol.MOSTRADOR, Rol.MOZO];

const MATRIZ: Array<[string, Rol[]]> = [
  ["/superadmin", [Rol.SUPERADMIN]],
  ["/superadmin/usuarios", [Rol.SUPERADMIN]],
  ["/admin", [Rol.ADMIN, Rol.SUPERADMIN]],
  ["/admin/productos", [Rol.ADMIN, Rol.SUPERADMIN]],
  ["/admin/estados", [Rol.ADMIN, Rol.SUPERADMIN]],
  ["/cocina", [Rol.COCINA, Rol.ADMIN]],
  ["/mostrador", [Rol.MOSTRADOR, Rol.ADMIN, Rol.COCINA]],
  ["/mozo", [Rol.MOZO, Rol.ADMIN]],
];

test.describe("matriz de rutas por rol", () => {
  for (const [ruta, permitidos] of MATRIZ) {
    for (const rol of TODOS) {
      const puede = permitidos.includes(rol);
      test(`${rol} ${puede ? "entra" : "no entra"} a ${ruta}`, () => {
        expect(canAccess(ruta, rol)).toBe(puede);
        const decision = resolveAccess(ruta, fakeJwt(rol));
        expect(decision).toEqual(puede ? { action: "allow" } : { action: "redirect", to: homeForRole(rol) });
      });
    }
  }

  test("rutas públicas no están protegidas", () => {
    for (const ruta of ["/", "/login", "/administracion", "/cocinas"]) {
      expect(rolesForPath(ruta)).toBeNull();
      expect(resolveAccess(ruta, undefined)).toEqual({ action: "allow" });
    }
  });

  test("el home de cada rol es accesible para ese rol (sin loops)", () => {
    for (const rol of TODOS) {
      expect(canAccess(homeForRole(rol), rol)).toBe(true);
    }
    expect(homeForRole(Rol.MOSTRADOR)).toBe("/mostrador");
    expect(homeForRole("ROLE_DESCONOCIDO")).toBe("/login");
  });
});

test.describe("sesión en la cookie", () => {
  test("sin cookie → login", () => {
    expect(resolveAccess("/admin/dashboard", undefined)).toEqual({ action: "redirect", to: "/login", clearSession: false });
  });

  test("token ilegible → login y borra la cookie", () => {
    expect(resolveAccess("/cocina", "basura")).toEqual({ action: "redirect", to: "/login", clearSession: true });
  });

  test("token vencido → login y borra la cookie", () => {
    const vencido = fakeJwt(Rol.ADMIN, { exp: Math.floor(Date.now() / 1000) - 3600 });
    expect(resolveAccess("/admin", vencido)).toEqual({ action: "redirect", to: "/login", clearSession: true });
  });

  test("rol desconocido → login", () => {
    expect(resolveAccess("/admin", fakeJwt("ROLE_OTRO"))).toMatchObject({ action: "redirect", to: "/login" });
  });

  test("lee el claim `roles` como lo serializa el backend y como strings", () => {
    expect(decodeSessionToken(fakeJwt(Rol.MOSTRADOR))?.rol).toBe(Rol.MOSTRADOR);
    expect(decodeSessionToken(fakeJwt(Rol.COCINA, { roles: [Rol.COCINA] }))?.rol).toBe(Rol.COCINA);
  });
});
