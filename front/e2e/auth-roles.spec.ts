import { test, expect } from "@playwright/test";
import { CUENTAS, login } from "./helpers";

test.describe("Auth y roles", () => {
  test("login inválido muestra error y no redirige", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Usuario", { exact: true }).fill("noexiste");
    await page.getByLabel("Contraseña", { exact: true }).fill("malmal123");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page.getByText(/credenciales|inválid|incorrect|error/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/login/);
  });

  for (const [rol, cuenta, url] of [
    ["superadmin", CUENTAS.superadmin, /\/superadmin/],
    ["admin", CUENTAS.adminRecoleta, /\/admin\/dashboard/],
    ["cocina", CUENTAS.cocinaRecoleta, /\/cocina/],
  ] as const) {
    test(`rol ${rol} aterriza en su panel`, async ({ page }) => {
      await login(page, cuenta, url);
      await expect(page).toHaveURL(url);
    });
  }

  test("cocina no puede entrar al panel de admin", async ({ page }) => {
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    await page.goto("/admin/productos");
    await expect(page).toHaveURL(/\/cocina/, { timeout: 15_000 });
  });

  test("sin sesión, una ruta protegida redirige a login", async ({ page }) => {
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
  });

  test("token borrado en runtime -> vuelve a login", async ({ page }) => {
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.goto("/admin/productos");
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
  });

  // Navegación horizontal: las secciones van en la barra y las pantallas, en los subtabs de la
  // sección abierta. Reportes es un subtab de "Negocio".
  const seccion = (page: import("@playwright/test").Page, nombre: string) =>
    page
      .getByRole("navigation", { name: "Navegación principal" })
      .filter({ visible: true })
      .getByRole("link", { name: nombre, exact: true });
  const subtab = (page: import("@playwright/test").Page, nombre: string) =>
    page
      .getByRole("navigation", { name: /^Pantallas de / })
      // el nombre puede incluir un badge (ej. "Reportes PREMIUM"), así que se matchea el comienzo
      .getByRole("link", { name: new RegExp(`^${nombre}(\\s|$)`) });

  test("plan BÁSICO: Negocio no muestra Reportes", async ({ page }) => {
    await login(page, CUENTAS.adminCentro, /\/admin\/dashboard/);
    await seccion(page, "Negocio").click();
    await expect(subtab(page, "Configuración")).toBeVisible({ timeout: 15_000 });
    await expect(subtab(page, "Reportes")).toHaveCount(0);
  });

  test("plan PREMIUM: Negocio sí muestra Reportes", async ({ page }) => {
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await seccion(page, "Negocio").click();
    await expect(subtab(page, "Reportes")).toBeVisible({ timeout: 15_000 });
  });
});
