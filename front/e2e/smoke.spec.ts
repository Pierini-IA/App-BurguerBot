import { test, expect } from "@playwright/test";
import { CUENTAS, login, vigilarConsola, assertSinErrores } from "./helpers";

test.describe("Smoke", () => {
  test("landing pública carga sin errores", async ({ page }) => {
    const errores = vigilarConsola(page);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Ingresar" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/WhatsApp/);
    await assertSinErrores(errores);
  });

  // Recoleta es PREMIUM: tiene todas las pantallas del panel (con la navegación de subtabs).
  test("admin recorre todas las secciones sin errores de consola", async ({ page }) => {
    // 16 pantallas: con `next dev` cada una compila la primera vez
    test.setTimeout(180_000);
    const errores = vigilarConsola(page);
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    for (const ruta of [
      "/admin/dashboard",
      "/admin/pedidos",
      "/admin/productos",
      "/admin/ingredientes",
      "/admin/categorias",
      "/admin/extras",
      "/admin/mesas",
      "/admin/personal",
      "/admin/reservas",
      "/admin/inbox",
      "/admin/caja",
      "/admin/bot",
      "/admin/uso",
      "/admin/estados",
      "/admin/configuracion",
      "/admin/reportes",
    ]) {
      await page.goto(ruta);
      await expect(page.locator("h1, h2, h4").first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(300);
    }
    await assertSinErrores(errores);
  });

  test("superadmin recorre sus secciones sin errores", async ({ page }) => {
    const errores = vigilarConsola(page);
    await login(page, CUENTAS.superadmin, /\/superadmin/);
    for (const ruta of ["/superadmin", "/superadmin/locales", "/superadmin/usuarios", "/superadmin/uso"]) {
      await page.goto(ruta);
      await expect(page.locator("h1, h2, h4, h6").first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(300);
    }
    await assertSinErrores(errores);
  });
});
