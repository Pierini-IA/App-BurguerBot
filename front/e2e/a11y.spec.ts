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

  test("con 'reducir movimiento' todo queda quieto y legible (sin sección fijada)", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByText("Pizzería de ejemplo")).toBeVisible();
    // Los cuatro pasos se ven apilados, cada uno con su título.
    await expect(page.locator("#como-funciona")).not.toHaveAttribute("data-pin", "on");
    await expect(page.getByRole("heading", { level: 3, name: /El bot arma el pedido/ })).toBeVisible();
    // Los carruseles no rotan solos: no hay botón de pausa.
    await expect(page.getByRole("button", { name: "Pausar la rotación" })).toHaveCount(0);
    await context.close();
  });

  test("carruseles: flechas, puntos, teclado y pausa", async ({ page }) => {
    await page.goto("/");
    const rubros = page.getByRole("region", { name: "Rubros gastronómicos" });
    await rubros.scrollIntoViewIfNeeded();
    const pausa = rubros.getByRole("button", { name: "Pausar la rotación" });
    await pausa.click();
    await expect(rubros.getByRole("button", { name: "Reanudar la rotación" })).toBeVisible();
    await rubros.getByRole("button", { name: "Ver Cafés" }).click();
    await expect(rubros.getByRole("button", { name: "Ver Cafés" })).toHaveAttribute("aria-current", "true");
    await rubros.getByRole("button", { name: "Siguiente" }).click();
    await expect(rubros.getByRole("button", { name: "Ver Pizzerías" })).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(rubros.getByRole("button", { name: "Ver Cafés" })).toHaveAttribute("aria-current", "true");
    await expect(rubros.getByRole("group", { name: "1 de 8: Cafés" })).toHaveAttribute("data-active", "true");
  });

  test("editor del bot: la plantilla elegida reescribe la respuesta del simulador", async ({ page }) => {
    await page.goto("/");
    const plantillas = page.getByRole("radiogroup", { name: "Plantilla de voz" });
    await plantillas.scrollIntoViewIfNeeded();
    await expect(plantillas.getByRole("radio", { name: /Canchera/ })).toHaveAttribute("aria-checked", "true");
    const log = page.getByRole("log", { name: "Conversación del simulador" });

    await plantillas.getByRole("radio", { name: /Premium/ }).click();
    await expect(plantillas.getByRole("radio", { name: /Premium/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Usted", { exact: true })).toBeVisible();
    await expect(log).toContainText("Buenas noches. Hoy le ofrecemos");

    // Teclado: flecha a la derecha elige la siguiente (patrón radiogroup).
    await page.keyboard.press("ArrowRight");
    await expect(plantillas.getByRole("radio", { name: /Ágil/ })).toHaveAttribute("aria-checked", "true");
    await expect(log).toContainText("Grande de muzza: $ 9.900 hoy.");

    // Pregunta sugerida y texto libre.
    await page.getByRole("button", { name: "¿Hasta qué hora abren?" }).click();
    await expect(log).toContainText("Hasta las 23:30.");
    await page.getByLabel("Escribile al bot como si fueras un cliente").fill("¿Llegan a Palermo?");
    await page.getByRole("button", { name: "Enviar al simulador" }).click();
    await expect(log).toContainText("Envío a Palermo: $ 1.500");
  });

  test("metadata multicanal para buscadores y redes", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/WhatsApp, Instagram y Messenger/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Instagram/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /pizzerías/);
  });
});
