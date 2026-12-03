import { test, expect } from "@playwright/test";
import { CUENTAS, limpiarPedidos, login, seedPedido, vigilarConsola, assertSinErrores } from "./helpers";

/** Requiere el backend en :8080 (ver playwright.config.ts). */
// Cancela el pedido sembrado: no queda activo en los tableros para la próxima corrida.
test.afterEach(async ({ request }) => {
  await limpiarPedidos(request);
});

test.describe("Admin — Dashboard", () => {
  test("muestra KPIs, últimos pedidos y stock bajo; refresca", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    const pedido = await seedPedido(request, CUENTAS.adminRecoleta);

    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);

    await expect(page.getByTestId("kpi-ingresos")).toContainText("$", { timeout: 15_000 });
    await expect(page.getByTestId("kpi-pedidos")).toContainText(/\d/);
    await expect(page.getByTestId("kpi-reservas")).toContainText(/\d/);
    await expect(page.getByTestId("kpi-ticket")).toBeVisible();
    await expect(page.getByRole("region", { name: "Últimos pedidos" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Stock bajo" })).toBeVisible();

    // el pedido recién creado aparece en "últimos pedidos"
    await expect(page.getByText(new RegExp(`#${pedido.id}\\b`)).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /actualizar dashboard/i }).click();
    await expect(page.getByTestId("kpi-ingresos")).toContainText("$", { timeout: 15_000 });

    await page.getByRole("link", { name: "Ver todo: pedidos" }).click();
    await expect(page).toHaveURL(/\/admin\/pedidos/);

    await assertSinErrores(errores);
  });
});
