import { test, expect, type Page } from "@playwright/test";
import { auditar } from "./axe";
import { sesionSimulada, simularApi } from "./api-simulada";

/**
 * Admin → Estados de pedidos (ADR-017), con la API simulada (proyecto `sin-backend`): renombrar,
 * saltear un paso, aplicar una plantilla y accesibilidad.
 */

async function abrir(page: Page) {
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page);
  await page.goto("/admin/estados");
  await expect(page.getByRole("heading", { level: 1, name: "Estados de pedidos" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("fase-listo")).toBeVisible();
}

const vista = (page: Page) => page.getByTestId("vista-previa");
const columnasCocina = (page: Page) => vista(page).getByRole("list", { name: "Columnas de cocina" });

test.describe("Admin — Estados de pedidos", () => {
  test("renombrar una fase actualiza la vista previa y se guarda", async ({ page }) => {
    await abrir(page);
    await expect(columnasCocina(page)).toContainText("En preparación");

    const nombre = page.getByTestId("fase-en_preparacion").getByLabel("Nombre visible");
    await nombre.fill("Armando tu pote");
    await expect(columnasCocina(page)).toContainText("Armando tu pote");

    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await expect(guardar).toBeEnabled();
    const put = page.waitForRequest((r) => r.url().includes("/local/estados") && r.method() === "PUT");
    await guardar.click();
    const body = (await put).postDataJSON() as { fases: Array<{ fase: string; nombre: string }> };
    expect(body.fases.find((f) => f.fase === "EN_PREPARACION")?.nombre).toBe("Armando tu pote");
    await expect(page.getByText("Estados guardados")).toBeVisible();
    await expect(guardar).toBeDisabled();
  });

  test("el aviso se ve con los datos de ejemplo", async ({ page }) => {
    await abrir(page);
    await expect(page.getByTestId("aviso-renderizado")).toContainText("Ana");
    await expect(page.getByTestId("aviso-renderizado")).toContainText("#128");
  });

  test("saltear «Listo» saca la columna de la vista previa", async ({ page }) => {
    await abrir(page);
    await expect(columnasCocina(page)).toContainText("Listos");

    await page.getByTestId("fase-listo").getByLabel("Saltear este paso").click();
    await expect(columnasCocina(page)).not.toContainText("Listos");
    await expect(page.getByTestId("fase-listo")).toContainText("Salteado");
  });

  test("no deja saltear preparación y listo a la vez", async ({ page }) => {
    await abrir(page);
    await page.getByTestId("fase-en_preparacion").getByLabel("Saltear este paso").click();
    await page.getByTestId("fase-listo").getByLabel("Saltear este paso").click();
    await expect(page.getByRole("alert").filter({ hasText: "a la vez" }).first()).toBeVisible();
  });

  test("aplicar una plantilla pide confirmación y carga sus nombres", async ({ page }) => {
    await abrir(page);
    await page.getByLabel("Plantilla", { exact: true }).selectOption("HELADERIA");
    await page.getByRole("button", { name: "Aplicar plantilla" }).click();

    const dialogo = page.getByRole("alertdialog");
    await expect(dialogo).toContainText("Heladería");
    await dialogo.getByRole("button", { name: "Aplicar" }).click();

    await expect(page.getByText("Plantilla «Heladería» aplicada")).toBeVisible();
    await expect(page.getByTestId("fase-en_preparacion").getByLabel("Nombre visible")).toHaveValue("Armando tu pote");
  });

  test("sin violaciones de accesibilidad (axe)", async ({ page }) => {
    await abrir(page);
    await page.waitForTimeout(500);
    await auditar(page, { contexto: "/admin/estados" });
  });
});
