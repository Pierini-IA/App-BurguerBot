import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Accesibilidad (WCAG 2.1 AA) de las pantallas públicas en claro y oscuro.
 * Es el control de contraste del dorado: no necesita el backend.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** Recorre la página para que entren todas las animaciones de "aparecer al hacer scroll". */
async function revelarTodo(page: Page) {
  await page.evaluate(async () => {
    const paso = Math.max(200, Math.floor(window.innerHeight * 0.6));
    for (let y = 0; y <= document.body.scrollHeight; y += paso) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  // las entradas duran 0.6 s (+ el stagger); damos margen para que terminen
  await page.waitForTimeout(1500);
}

async function auditar(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  const resumen = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`
  );
  expect(resumen, `violaciones de axe:\n${resumen.join("\n")}`).toEqual([]);
}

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
