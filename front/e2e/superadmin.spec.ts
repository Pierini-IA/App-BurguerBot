import { test, expect, type APIRequestContext } from "@playwright/test";
import { auditar } from "./axe";
import { API, CUENTAS, authHeaders, login, uniq, vigilarConsola, assertSinErrores } from "./helpers";

/** Lo que crean los tests, para borrarlo por API al final (no se acumula entre corridas). */
const creados: { locales: string[]; usuarios: string[] } = { locales: [], usuarios: [] };

async function borrarCreados(request: APIRequestContext) {
  const headers = await authHeaders(request, CUENTAS.superadmin);
  const telefonos = creados.locales.splice(0);
  if (telefonos.length) {
    const locales = (await (await request.get(`${API}/superadmin/locales`, { headers })).json()) as Array<{
      id: number;
      telefono: string;
    }>;
    for (const l of locales.filter((x) => telefonos.includes(x.telefono))) {
      await request.delete(`${API}/superadmin/locales/${l.id}`, { headers }).catch(() => undefined);
    }
  }
  const usernames = creados.usuarios.splice(0);
  if (usernames.length) {
    const usuarios = (await (await request.get(`${API}/superadmin/usuarios`, { headers })).json()) as Array<{
      id: number;
      username: string;
    }>;
    for (const u of usuarios.filter((x) => usernames.includes(x.username))) {
      await request.delete(`${API}/superadmin/usuarios/${u.id}`, { headers }).catch(() => undefined);
    }
  }
}

test.describe("SuperAdmin", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, CUENTAS.superadmin, /\/superadmin/);
  });

  test.afterEach(async ({ request }) => {
    await borrarCreados(request);
  });

  test("resumen muestra los totales", async ({ page }) => {
    const errores = vigilarConsola(page);
    await page.goto("/superadmin");
    await expect(page.getByText(/locales totales/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/usuarios totales/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Locales por plan" })).toBeVisible();
    await assertSinErrores(errores);
  });

  test("crea un local con plan y vencimiento, y se ve vencido", async ({ page }) => {
    const nombre = `Local E2E ${uniq()}`;
    const tel = "+54911" + String(Date.now()).slice(-8);
    creados.locales.push(tel);
    await page.goto("/superadmin/locales");

    await page.getByRole("button", { name: /nuevo local/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/nombre del local/i).fill(nombre);
    await dialog.getByLabel(/dirección/i).fill("Av. Siempre Viva 742");
    await dialog.getByLabel(/teléfono/i).fill(tel);
    await dialog.getByLabel("Plan", { exact: true }).click();
    await page.getByRole("option", { name: /estándar/i }).click();
    await dialog.getByLabel("Inicio del plan").fill("2026-01-01");
    await dialog.getByLabel("Vencimiento").fill("2026-02-01");
    await dialog.getByRole("button", { name: /crear local/i }).click();

    await expect(page.getByText(/local creado/i)).toBeVisible({ timeout: 15_000 });
    const fila = page.getByRole("row", { name: new RegExp(nombre) });
    await expect(fila).toBeVisible();
    await expect(fila.getByText("Estándar")).toBeVisible();
    await expect(fila.getByText("Vencido")).toBeVisible();
  });

  test("valida el formulario de local", async ({ page }) => {
    await page.goto("/superadmin/locales");
    await page.getByRole("button", { name: /nuevo local/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/teléfono/i).fill("1234");
    await dialog.getByRole("button", { name: /crear local/i }).click();
    await expect(dialog.getByText(/al menos 3 caracteres/i)).toBeVisible();
    await expect(dialog.getByText(/formato internacional/i)).toBeVisible();
  });

  test("crea un usuario de cocina para un local", async ({ page }) => {
    const username = `coci_${uniq()}`;
    creados.usuarios.push(username);
    await page.goto("/superadmin/usuarios");

    await page.getByRole("button", { name: /nuevo usuario/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Username").fill(username);
    await dialog.getByLabel("Contraseña", { exact: true }).fill("Cocina123!");
    await dialog.getByLabel("Rol").click();
    await page.getByRole("option", { name: /cocina/i }).click();
    await dialog.getByLabel("Local", { exact: true }).click();
    await page.getByRole("option", { name: new RegExp(CUENTAS.adminRecoleta.tel.replace("+", "\\+")) }).click();
    await dialog.getByLabel(/email/i).fill(`${username}@example.com`);
    await dialog.getByRole("button", { name: /^crear$/i }).click();

    await expect(page.getByRole("row", { name: new RegExp(username) })).toBeVisible({ timeout: 15_000 });
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`accesibilidad AA — ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
      test.use({ colorScheme });

      for (const ruta of ["/superadmin", "/superadmin/locales", "/superadmin/usuarios"]) {
        test(ruta, async ({ page }) => {
          await page.goto(ruta);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
          await expect(page.locator("[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
          await auditar(page);
        });
      }

      test("formulario de usuario abierto", async ({ page }) => {
        await page.goto("/superadmin/usuarios");
        await page.getByRole("button", { name: /nuevo usuario/i }).click();
        await page.getByRole("dialog").getByRole("button", { name: /^crear$/i }).click();
        await expect(page.getByRole("dialog").getByText(/al menos 4 caracteres/i)).toBeVisible();
        await auditar(page);
      });
    });
  }
});
