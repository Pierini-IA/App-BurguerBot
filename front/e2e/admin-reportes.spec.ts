import { test, expect, type Page } from "@playwright/test";
import { auditar as auditarAxe } from "./axe";
import {
  API,
  CUENTAS,
  limpiarPedidos,
  login,
  seccionNav,
  seedPedido,
  subtabNav,
  tokenApi,
  vigilarConsola,
  assertSinErrores,
} from "./helpers";

/**
 * Admin → Reportes (L8). Requiere el backend en :8080 con el seed de los locales demo:
 * - admin_recoleta: plan PREMIUM (ve los reportes)
 * - admin_palermo: plan ESTÁNDAR (el backend responde 402 → estado «plan Premium»)
 */

/** Audita el contenido de la sección (el shell del panel tiene su propia cobertura). */
const auditar = (page: Page) => auditarAxe(page, { include: "main" });

// Cancela el pedido sembrado al terminar (no queda activo en los tableros).
test.afterEach(async ({ request }) => {
  await limpiarPedidos(request);
});

async function esperarReportes(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Productos más vendidos" })).toBeVisible({ timeout: 15_000 });
}

test.describe("Admin — Reportes (PREMIUM)", () => {
  test("KPIs, gráfico, ranking, comparación, agrupación y rango personalizado", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    // un pedido EN_PREPARACION cuenta como ingreso (PENDIENTE no), así el ranking tiene datos
    const pedido = await seedPedido(request, CUENTAS.adminRecoleta);
    const token = await tokenApi(request, CUENTAS.adminRecoleta);
    const confirmar = await request.patch(`${API}/cocina/pedidos/${pedido.id}/estado?nuevoEstado=EN_PREPARACION`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(confirmar.ok(), `pasar a preparación (status ${confirmar.status()})`).toBeTruthy();

    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);

    // navegación horizontal: Reportes es un subtab de "Negocio" para un local PREMIUM
    await seccionNav(page, "Negocio").click();
    await subtabNav(page, "Reportes").click();
    await expect(page).toHaveURL(/\/admin\/reportes/);
    await esperarReportes(page);

    await expect(page.getByText("Ingresos", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Ticket promedio", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Contra el período anterior" })).toBeVisible();
    const ranking = page.getByRole("region", { name: "Productos más vendidos" });
    await expect(ranking.getByRole("listitem").first()).toBeVisible();
    await expect(page.getByText("Sin ventas en este período")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /qué cuenta «ingresos»/i })).toBeVisible();

    // tabla alternativa del gráfico
    await page.locator("summary", { hasText: "Ver datos en tabla" }).first().click();
    await expect(page.getByRole("table", { name: "Ventas por día" })).toBeVisible();

    // agrupado por semana y por mes
    await page.getByRole("button", { name: "Semana", exact: true }).click();
    await expect(page.getByText(/^Semanas de /)).toBeVisible();
    await page.getByRole("button", { name: "Mes", exact: true }).click();
    await expect(page.getByText(/^Meses de \d{4}/)).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

    // presets
    await page.getByRole("button", { name: "7 días" }).click();
    await expect(page.getByRole("button", { name: "7 días" })).toHaveAttribute("aria-pressed", "true");
    await esperarReportes(page);

    // rango personalizado inválido → mensaje; válido → recarga
    await page.getByRole("button", { name: "Personalizado" }).click();
    await page.getByLabel("Desde").fill("2026-11-20");
    await page.getByLabel("Hasta").fill("2026-11-10");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText(/anterior o igual/);
    await page.getByLabel("Hasta").fill("2026-11-25");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    await esperarReportes(page);

    await assertSinErrores(errores);
  });
});

test.describe("Admin — Reportes sin plan Premium (402)", () => {
  test("muestra el estado «disponible en el plan Premium» y no un error", async ({ page }) => {
    const errores = vigilarConsola(page);
    const respuesta402 = page.waitForResponse((r) => r.url().includes("/api/reportes/") && r.status() === 402);

    await login(page, CUENTAS.adminPalermo, /\/admin\/dashboard/);
    // sin la feature, "Negocio" no ofrece Reportes (sí sus otras pantallas, ej. Configuración)
    await seccionNav(page, "Negocio").click();
    await expect(subtabNav(page, "Configuración")).toBeVisible({ timeout: 15_000 });
    await expect(subtabNav(page, "Reportes")).toHaveCount(0);

    await page.goto("/admin/reportes");
    await respuesta402;
    await expect(page.getByRole("heading", { name: /disponibles en el plan premium/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/no se pudieron cargar/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Actualizar" })).toHaveCount(0);

    await assertSinErrores(errores);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Reportes — accesibilidad AA en modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test("vista PREMIUM", async ({ page }) => {
      await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
      await page.goto("/admin/reportes");
      await esperarReportes(page);
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });

    test("estado plan Premium (402)", async ({ page }) => {
      await login(page, CUENTAS.adminPalermo, /\/admin\/dashboard/);
      await page.goto("/admin/reportes");
      await expect(page.getByRole("heading", { name: /disponibles en el plan premium/i })).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });
  });
}
