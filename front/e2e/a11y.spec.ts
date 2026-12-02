import { test, expect } from "@playwright/test";
import { auditar, revelarTodo } from "./axe";

/**
 * Accesibilidad (WCAG 2.1 AA) de las pantallas públicas en claro y oscuro.
 * Es el control de contraste del dorado: no necesita el backend.
 */

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accesibilidad AA — modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test("login", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });

    test("login con errores de validación", async ({ page }) => {
      await page.goto("/login");
      await page.getByRole("button", { name: "Ingresar" }).click();
      await expect(page.getByText(/al menos 3 caracteres/)).toBeVisible();
      await auditar(page);
    });

    test("landing", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await revelarTodo(page);
      await auditar(page);
    });
  });
}

test.describe("Landing — hero", () => {
  test("el título y el CTA se ven sin JavaScript (no dependen de la animación de entrada)", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    const titulo = page.getByRole("heading", { level: 1 });
    await expect(titulo).toContainText(/WhatsApp, Instagram y Messenger/);
    // Sin opacity 0 heredada: el texto principal es visible apenas llega el HTML.
    const opacidad = await titulo.evaluate((el) => {
      let nodo: Element | null = el;
      let total = 1;
      while (nodo) {
        total *= Number(getComputedStyle(nodo).opacity);
        nodo = nodo.parentElement;
      }
      return total;
    });
    expect(opacidad).toBe(1);
    await expect(page.getByRole("link", { name: "Pedir una demo" }).first()).toBeVisible();
    await expect(page.getByText("Pizzería de ejemplo")).toBeVisible();
    await context.close();
  });

  test("metadata multicanal para buscadores y redes", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/WhatsApp, Instagram y Messenger/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Instagram/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /pizzerías/);
  });
});
