import { test, expect } from "@playwright/test";
import { CUENTAS, limpiarPedidos, login, seedPedido, vigilarConsola, assertSinErrores } from "./helpers";

/** Requiere el backend en :8080 (ver playwright.config.ts). */
// Cancela el pedido sembrado: no queda activo en los tableros para la próxima corrida.
test.afterEach(async ({ request }) => {
  await limpiarPedidos(request);
});

test.describe("Admin — Pedidos", () => {
  test("lista, filtros, detalle, avance de estado y cancelación", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    const pedido = await seedPedido(request, CUENTAS.adminRecoleta, { modalidad: "RETIRAR" });

    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.goto("/admin/pedidos");

    const buscar = page.getByRole("searchbox", { name: /buscar/i });
    await expect(page.getByRole("table", { name: "Pedidos" })).toBeVisible({ timeout: 15_000 });
    await buscar.fill(String(pedido.id));
    const fila = page.locator(`tr[data-pedido-id="${pedido.id}"]`);
    await expect(fila).toBeVisible();
    await expect(fila.getByText(/para retirar/i)).toBeVisible();

    const estados = page.getByRole("group", { name: "Filtrar por estado" });
    await estados.getByRole("button", { name: /Activos/ }).click();
    await expect(fila).toBeVisible();
    await estados.getByRole("button", { name: /Entregados/ }).click();
    await expect(fila).toHaveCount(0);
    await estados.getByRole("button", { name: /Todos/ }).click();

    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await expect(fila).toHaveCount(0);
    await page.getByRole("button", { name: "Todas", exact: true }).click();
    await expect(fila).toBeVisible();

    // detalle y avance según ADR-007
    await page.getByRole("button", { name: `Ver detalle del pedido #${pedido.id}`, exact: true }).click();
    const detalle = page.getByRole("dialog", { name: `Pedido #${pedido.id}` });
    await expect(detalle).toBeVisible();
    await expect(detalle.getByRole("list", { name: "Recorrido del pedido" })).toContainText("Entregado");

    await detalle.getByRole("button", { name: "Empezar preparación" }).click();
    await expect(page.getByText(`Pedido #${pedido.id}: En preparación`)).toBeVisible({ timeout: 15_000 });

    // cancelar con confirmación (EN_PREPARACION → CANCELADO es válida para ADMIN)
    await detalle.getByRole("button", { name: "Cancelar pedido" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, cancelar pedido" }).click();
    await expect(page.getByText(`Pedido #${pedido.id}: Cancelado`)).toBeVisible({ timeout: 15_000 });
    await expect(detalle).toContainText("no admite más cambios");

    await assertSinErrores(errores);
  });

  test("filtro de fechas: 'Ayer' no muestra el pedido de hoy", async ({ page, request }) => {
    const pedido = await seedPedido(request, CUENTAS.adminRecoleta);
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.goto("/admin/pedidos");
    await expect(page.getByRole("table", { name: "Pedidos" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("searchbox", { name: /buscar/i }).fill(String(pedido.id));
    const fila = page.locator(`tr[data-pedido-id="${pedido.id}"]`);
    await expect(fila).toBeVisible();

    await page.getByRole("button", { name: "Ayer", exact: true }).click();
    await expect(fila).toHaveCount(0, { timeout: 10_000 });

    await page.getByRole("button", { name: "Hoy", exact: true }).click();
    await expect(fila).toBeVisible({ timeout: 10_000 });
  });
});
