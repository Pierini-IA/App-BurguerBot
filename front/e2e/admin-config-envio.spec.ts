import { test, expect, type Page } from "@playwright/test";
import { sesionSimulada, simularApi, type PlanSimulado } from "./api-simulada";

/**
 * Admin → Configuración: costo de envío para los planes sin bot (API simulada, proyecto
 * `sin-backend`). El costo vive en la personalización del bot y el PUT la reemplaza entera,
 * así que el resto de la personalización tiene que viajar intacto.
 */

type Personalizacion = {
  plantilla: string | null;
  voz: Record<string, unknown>;
  mensajes: Record<string, unknown>;
  negocio: { costoEnvio: number | null } & Record<string, unknown>;
};

async function abrir(page: Page, plan: PlanSimulado) {
  const puts: Personalizacion[] = [];
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    plan,
    rutas: ({ path, metodo, route }) => {
      if (path === "/local/mi-local/bot" && metodo === "PUT") {
        const body = route.request().postDataJSON() as Personalizacion;
        puts.push(body);
        return body;
      }
      return undefined;
    },
  });
  await page.goto("/admin/configuracion");
  await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Delivery", { exact: true })).toBeVisible();
  return puts;
}

test.describe("Admin — Configuración: costo de envío sin bot", () => {
  test("plan Básico: ve el campo, lo guarda y el PUT conserva el resto de la personalización", async ({ page }) => {
    const puts = await abrir(page, "BASICO");

    const campo = page.getByLabel("Costo de envío");
    await expect(campo).toHaveValue("1500");
    const guardar = page.getByRole("button", { name: "Guardar costo de envío" });
    await expect(guardar).toBeDisabled();

    await campo.fill("2.500,50");
    await expect(guardar).toBeEnabled();
    const put = page.waitForRequest((r) => r.url().includes("/local/mi-local/bot") && r.method() === "PUT");
    await guardar.click();
    await put;

    expect(puts).toHaveLength(1);
    const body = puts[0];
    expect(body.negocio.costoEnvio).toBe(2500.5);
    // todo lo demás, igual que vino del GET
    expect(body.plantilla).toBe("CLASICA");
    expect(body.voz).toMatchObject({ nombreBot: "Tomi", tono: "AMABLE", registro: "VOS", emojis: "POCOS" });
    expect(body.mensajes).toEqual({ saludo: "¡Hola! Bienvenido", fueraDeHorario: null });
    expect(body.negocio.zonasEnvio).toEqual(["Palermo"]);
    expect(body.negocio.mediosPago).toEqual(["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO", "QR"]);
    expect(body.negocio.notas).toBeNull();
    expect(body.negocio.promosDestacadas).toEqual([]);

    await expect(page.getByText("Costo de envío guardado")).toBeVisible();
    await expect(campo).toHaveValue("2500,5");
    await expect(guardar).toBeDisabled();
    // el form principal no quedó con cambios
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  });

  test("plan Básico: vacío = sin costo (null) y un negativo no se manda", async ({ page }) => {
    const puts = await abrir(page, "BASICO");
    const campo = page.getByLabel("Costo de envío");
    const guardar = page.getByRole("button", { name: "Guardar costo de envío" });

    await campo.fill("-100");
    await guardar.click();
    await expect(page.locator("#cfg-costo-envio-error")).toContainText("negativo");
    await expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(puts).toHaveLength(0);

    await campo.fill("");
    const put = page.waitForRequest((r) => r.url().includes("/local/mi-local/bot") && r.method() === "PUT");
    await campo.press("Enter"); // Enter guarda el costo, no la configuración
    await put;
    expect(puts).toHaveLength(1);
    expect(puts[0].negocio.costoEnvio).toBeNull();
    expect(puts[0].negocio.zonasEnvio).toEqual(["Palermo"]);
  });

  test("plan con bot: no hay campo, solo el enlace a la página del bot", async ({ page }) => {
    await abrir(page, "PREMIUM");
    await expect(page.getByText("El costo de envío se configura en")).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Bot", exact: true })).toHaveAttribute("href", "/admin/bot");
    await expect(page.getByLabel("Costo de envío")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Guardar costo de envío" })).toHaveCount(0);
  });
});
