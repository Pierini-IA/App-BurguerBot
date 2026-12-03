import { test, expect } from "@playwright/test";
import { CUENTAS, asegurarUsuario, login, seccionNav as seccion, subtabNav as subtab } from "./helpers";

test.describe("Auth y roles", () => {
  // MOSTRADOR y MOZO vienen en el seed; una base anterior a ese seed no los tiene.
  test.beforeAll(async ({ request }) => {
    await asegurarUsuario(request, CUENTAS.mostradorRecoleta, "ROLE_MOSTRADOR");
    await asegurarUsuario(request, CUENTAS.mozoRecoleta, "ROLE_MOZO");
  });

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
    ["mostrador", CUENTAS.mostradorRecoleta, /\/mostrador/],
    ["mozo", CUENTAS.mozoRecoleta, /\/mozo/],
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

  // Navegación horizontal (helpers `seccionNav` y `subtabNav`): Reportes es un subtab de "Negocio".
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
