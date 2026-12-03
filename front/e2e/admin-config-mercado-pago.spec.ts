import { test, expect, type Page } from "@playwright/test";
import { API_ORIGIN, TEL_DEMO, sesionSimulada, simularApi } from "./api-simulada";

/**
 * Admin → Configuración → Mercado Pago (ADR-021), con la API simulada (proyecto `sin-backend`).
 * El token se manda solo al guardar y nunca vuelve: el backend responde `conectado` y los
 * últimos 4. La sección se guarda aparte del form principal.
 */

type Conexion = { conectado: boolean; activo: boolean; tokenUltimos4: string | null; webhookSecretConfigurado: boolean };
type Llamada = { metodo: string; body: Record<string, unknown> | null };

const TOKEN = "APP_USR-1234567890123456-120312-abcdefabcdefabcdef-4321";
const SIN_CONECTAR: Conexion = { conectado: false, activo: false, tokenUltimos4: null, webhookSecretConfigurado: false };

async function abrir(page: Page, inicial: Conexion) {
  let estado = { ...inicial };
  const llamadas: Llamada[] = [];
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    plan: "PREMIUM",
    rutas: ({ path, metodo, route }) => {
      if (path !== "/local/mercado-pago") return undefined;
      if (metodo === "GET") return estado;
      if (metodo === "PUT") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        llamadas.push({ metodo, body });
        const token = typeof body.accessToken === "string" ? body.accessToken : null;
        estado = {
          conectado: estado.conectado || token !== null,
          activo: typeof body.activo === "boolean" ? body.activo : estado.activo,
          tokenUltimos4: token ? token.slice(-4) : estado.tokenUltimos4,
          webhookSecretConfigurado: estado.webhookSecretConfigurado || typeof body.webhookSecret === "string",
        };
        return estado;
      }
      if (metodo === "DELETE") {
        llamadas.push({ metodo, body: null });
        estado = { ...SIN_CONECTAR };
        return estado;
      }
      return undefined;
    },
  });
  await page.goto("/admin/configuracion");
  await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 2, name: "Mercado Pago" })).toBeVisible();
  return llamadas;
}

test.describe("Admin — Configuración: Mercado Pago", () => {
  test("sin conectar: valida el token, conecta y nunca vuelve a mostrar el token", async ({ page }) => {
    const llamadas = await abrir(page, SIN_CONECTAR);
    const seccion = page.getByTestId("mercado-pago");

    await expect(seccion.getByText("Sin conectar: el bot no ofrece Mercado Pago.")).toBeVisible();
    const conectar = page.getByRole("button", { name: "Conectar Mercado Pago" });
    await expect(conectar).toBeDisabled();
    // sin cuenta no hay interruptor ni "Desconectar"
    await expect(page.getByLabel("Ofrecer Mercado Pago en el chat", { exact: true })).toHaveCount(0);
    await expect(seccion.getByRole("button", { name: "Desconectar" })).toHaveCount(0);

    // la URL de notificaciones del local, lista para copiar
    await expect(page.getByLabel("URL de notificaciones", { exact: true })).toHaveValue(`${API_ORIGIN}/api/webhooks/mercadopago/${TEL_DEMO}`);
    await expect(page.getByRole("button", { name: "Copiar la URL de notificaciones de Mercado Pago" })).toBeVisible();

    // token cortado → error y no se manda nada
    const campoToken = page.getByLabel("Access token de Mercado Pago", { exact: true });
    await expect(campoToken).toHaveAttribute("type", "password");
    await campoToken.fill("APP_USR-123");
    await conectar.click();
    await expect(page.locator("#cfg-mp-token-error")).toContainText("incompleto");
    await expect(campoToken).toHaveAttribute("aria-invalid", "true");
    expect(llamadas).toHaveLength(0);

    await campoToken.fill(TOKEN);
    await page.getByLabel("Clave secreta de webhooks (opcional)", { exact: true }).fill("clave-secreta-123");
    const put = page.waitForRequest((r) => r.url().includes("/local/mercado-pago") && r.method() === "PUT");
    await conectar.click();
    await put;

    expect(llamadas).toEqual([{ metodo: "PUT", body: { accessToken: TOKEN, webhookSecret: "clave-secreta-123", activo: true } }]);
    await expect(page.getByText("Mercado Pago conectado")).toBeVisible();
    await expect(seccion.getByText("Cuenta conectada")).toBeVisible();
    await expect(seccion.getByText("4321", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Ofrecer Mercado Pago en el chat", { exact: true })).toBeChecked();
    // los campos se vacían: el token no queda en pantalla
    await expect(campoToken).toHaveValue("");
    await expect(page.locator("body")).not.toContainText(TOKEN);
    // el form principal no quedó con cambios
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  });

  test("conectada: pausa el cobro en el chat y desconecta con confirmación", async ({ page }) => {
    const llamadas = await abrir(page, { conectado: true, activo: true, tokenUltimos4: "9876", webhookSecretConfigurado: false });
    const seccion = page.getByTestId("mercado-pago");

    await expect(seccion.getByText("Cuenta conectada")).toBeVisible();
    await expect(page.getByLabel("Access token de Mercado Pago", { exact: true })).toHaveAttribute("placeholder", /9876/);
    await expect(page.getByRole("button", { name: "Guardar datos de Mercado Pago" })).toBeDisabled();

    const interruptor = page.getByLabel("Ofrecer Mercado Pago en el chat", { exact: true });
    await expect(interruptor).toBeChecked();
    await interruptor.click();
    await expect(interruptor).not.toBeChecked();
    expect(llamadas[0]).toEqual({ metodo: "PUT", body: { activo: false } });

    await seccion.getByRole("button", { name: "Desconectar" }).click();
    const dialogo = page.getByRole("alertdialog", { name: "¿Desconectar Mercado Pago?" });
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole("button", { name: "Desconectar" }).click();
    await expect(seccion.getByText("Sin conectar: el bot no ofrece Mercado Pago.")).toBeVisible();
    expect(llamadas.map((l) => l.metodo)).toEqual(["PUT", "DELETE"]);
  });

  test("Enter en el token guarda Mercado Pago y no la configuración", async ({ page }) => {
    const llamadas = await abrir(page, SIN_CONECTAR);
    const put = page.waitForRequest((r) => r.url().includes("/local/mercado-pago") && r.method() === "PUT");
    await page.getByLabel("Access token de Mercado Pago", { exact: true }).fill(TOKEN);
    await page.getByLabel("Access token de Mercado Pago", { exact: true }).press("Enter");
    await put;
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].body).toMatchObject({ accessToken: TOKEN });
  });

  test("a 375 px la sección entra sin scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrir(page, { conectado: true, activo: true, tokenUltimos4: "9876", webhookSecretConfigurado: true });
    const seccion = page.getByTestId("mercado-pago");
    await seccion.scrollIntoViewIfNeeded();
    await expect(seccion.getByRole("button", { name: "Guardar datos de Mercado Pago" })).toBeVisible();
    // la sección y sus controles más anchos (URL con su botón de copiar, token con el ojo) entran en pantalla
    for (const elemento of [
      seccion,
      page.getByRole("button", { name: "Copiar la URL de notificaciones de Mercado Pago" }),
      page.getByRole("button", { name: "Ver el token" }),
    ]) {
      const caja = await elemento.boundingBox();
      expect(caja).not.toBeNull();
      expect(caja!.x).toBeGreaterThanOrEqual(0);
      expect(caja!.x + caja!.width).toBeLessThanOrEqual(375);
    }
    // sin desborde horizontal dentro de la sección
    const desborda = await seccion.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(desborda).toBe(false);
  });
});
