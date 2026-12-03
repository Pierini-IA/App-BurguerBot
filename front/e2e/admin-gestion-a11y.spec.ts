import { test, expect } from "@playwright/test";
import { auditar as auditarAxe } from "./axe";
import { CUENTAS, login } from "./helpers";
import type { Page } from "@playwright/test";

/**
 * Se audita la página entera con los diálogos. Antes se excluía el `aside` del sidebar; con la
 * navegación horizontal ya no hay `aside`, y la barra superior (que también audita
 * `a11y-completo.spec.ts`) entra en la auditoría tal cual.
 */
const auditar = (page: Page, contexto: string) => auditarAxe(page, { contexto });

/**
 * Accesibilidad (WCAG 2.1 AA) de las pantallas de gestión del admin, en claro y oscuro:
 * la lista y el formulario abierto. Requiere el backend (datos reales del local demo).
 */

const PANTALLAS = [
  { ruta: "/admin/productos", titulo: "Productos", nuevo: /nuevo producto/i },
  { ruta: "/admin/ingredientes", titulo: "Ingredientes", nuevo: /nuevo ingrediente/i },
  { ruta: "/admin/categorias", titulo: "Categorías", nuevo: /nueva categoría/i },
  { ruta: "/admin/extras", titulo: "Extras", nuevo: /nuevo extra/i },
  { ruta: "/admin/mesas", titulo: "Mesas", nuevo: /nueva mesa/i },
];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Gestión del admin — AA modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });
    test.describe.configure({ timeout: 180_000 });

    test.beforeEach(async ({ page }) => {
      await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    });

    for (const p of PANTALLAS) {
      test(`${p.titulo}: lista y formulario`, async ({ page }) => {
        await page.goto(p.ruta);
        await expect(page.getByRole("heading", { level: 1, name: p.titulo })).toBeVisible({ timeout: 60_000 });
        await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
        // esperar a que termine la carga (tabla o estado vacío)
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 });
        await auditar(page, `${p.ruta} (lista)`);

        await page.getByRole("button", { name: p.nuevo }).first().click();
        const dialogo = page.getByRole("dialog");
        await expect(dialogo).toBeVisible();
        // vaciar el primer campo (mesas viene con número sugerido) y enviar, para auditar
        // también los mensajes de error; el diálogo tiene que seguir abierto
        await dialogo.locator("input").first().fill("");
        await dialogo.getByRole("button", { name: /^crear/i }).click();
        await expect(dialogo.locator('[data-slot="field-error"]').first()).toBeVisible();
        await page.waitForTimeout(400); // fin de la animación de entrada
        await expect(dialogo).toBeVisible();
        await auditar(page, `${p.ruta} (formulario)`);
      });
    }

    test("Ingredientes: el foco es visible al navegar con teclado", async ({ page }) => {
      await page.goto("/admin/ingredientes");
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 });
      const boton = page.getByRole("button", { name: /nuevo ingrediente/i }).first();
      await boton.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(boton).toBeFocused();
      const sombra = await boton.evaluate((el) => getComputedStyle(el).boxShadow);
      expect(sombra, "el anillo de foco se dibuja con box-shadow").not.toBe("none");
    });
  });
}
