import { test, expect, type Page } from "@playwright/test";
import { API, CUENTAS, authHeaders, login, uniq, vigilarConsola, assertSinErrores } from "./helpers";

/** Guarda y espera el toast; `.first()` porque un guardado anterior puede seguir en pantalla. */
async function guardar(page: Page) {
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByText(/configuración guardada/i).first()).toBeVisible({ timeout: 15_000 });
}

test.describe("Admin — Configuración", () => {
  test("edita horarios y modalidad y persiste tras recargar", async ({ page }) => {
    const errores = vigilarConsola(page);
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.goto("/admin/configuracion");

    await expect(page.getByRole("button", { name: /guardar cambios/i })).toBeDisabled({ timeout: 15_000 });

    const abre = page.getByLabel("Abre");
    const abrePrevio = await abre.inputValue();
    // un valor distinto del actual, así el cambio se nota aunque una corrida anterior lo haya dejado
    const abreNuevo = abrePrevio.startsWith("10:30") ? "10:45" : "10:30";
    await abre.fill(abreNuevo);
    // alterna "Delivery"
    const delivery = page.getByLabel("Delivery", { exact: true });
    const estabaDelivery = await delivery.isChecked();
    await delivery.click();
    await guardar(page);

    await page.reload();
    await expect(page.getByLabel("Abre")).toHaveValue(abreNuevo, { timeout: 15_000 });
    await expect(page.getByLabel("Delivery", { exact: true })).toBeChecked({ checked: !estabaDelivery });
    await assertSinErrores(errores);

    // Deja todo como estaba: otros specs crean pedidos DELIVERY en este local.
    await page.getByLabel("Abre").fill(abrePrevio.slice(0, 5));
    await page.getByLabel("Delivery", { exact: true }).click();
    await guardar(page);
    await page.reload();
    await expect(page.getByLabel("Delivery", { exact: true })).toBeChecked({ checked: estabaDelivery, timeout: 15_000 });
  });

  /**
   * Se hace con Centro (plan BÁSICO): el formulario de Meta está igual, pero su bot no responde,
   * así que pisar el token con uno de prueba no rompe las credenciales del local de la demo
   * (Recoleta), que el bot usa para el dry-run. El Phone Number ID se restaura al final; el token
   * no se puede borrar desde el panel (vacío = no cambiar), así que queda el de prueba.
   */
  test("token de WhatsApp: se guarda, no se re-expone, y vacío no lo borra", async ({ page, request }) => {
    const headers = await authHeaders(request, CUENTAS.adminCentro);
    const previa = await request.get(`${API}/local/mi-local/configuracion`, { headers });
    expect(previa.ok(), `leer configuración (status ${previa.status()})`).toBeTruthy();
    const phoneIdPrevio = ((await previa.json()).waPhoneId as string | null) ?? "";

    await login(page, CUENTAS.adminCentro, /\/admin\/dashboard/);
    await page.goto("/admin/configuracion");

    const phoneId = "PN-" + uniq();
    const token = "EAAG-" + uniq() + "-secret";
    // mostrar tokens => los campos pasan a type="text" (role textbox) y se pueden targetear
    await page.getByRole("button", { name: /ver tokens|ocultar tokens/i }).first().click();
    const tokenInput = page.getByRole("textbox", { name: "Access token", exact: true });
    await page.getByLabel("Phone Number ID").fill(phoneId);
    await tokenInput.fill(token);
    await guardar(page);

    await page.reload();
    await page.getByRole("button", { name: /ver tokens|ocultar tokens/i }).first().click();
    // el phone id sí vuelve; el token NO (campo vacío + hint "ya hay un token guardado")
    await expect(page.getByLabel("Phone Number ID")).toHaveValue(phoneId, { timeout: 15_000 });
    await expect(page.getByRole("textbox", { name: "Access token", exact: true })).toHaveValue("");
    await expect(page.getByText(/ya hay un token guardado/i).first()).toBeVisible();

    // guardar otro cambio sin tocar el token: sigue configurado
    await page.getByLabel("Phone Number ID").fill(phoneId + "x");
    await guardar(page);
    await page.reload();
    await expect(page.getByText(/ya hay un token guardado/i).first()).toBeVisible({ timeout: 15_000 });

    // restaurar el Phone Number ID que tenía el local
    const restaurar = await request.put(`${API}/local/mi-local/configuracion`, {
      headers,
      data: { waPhoneId: phoneIdPrevio },
    });
    expect(restaurar.ok(), `restaurar Phone Number ID (status ${restaurar.status()})`).toBeTruthy();
  });

  test("muestra la Callback URL del webhook con el teléfono del local", async ({ page }) => {
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.goto("/admin/configuracion");
    await expect(page.getByText(/para configurar el webhook en meta/i)).toBeVisible({ timeout: 15_000 });
    // por su etiqueta: en la página hay otras URLs de solo lectura (Instagram, Messenger, Mercado Pago)
    const url = page.getByLabel("Callback URL del webhook", { exact: true });
    await expect(url).toHaveValue(/\/api\/webhooks\/meta\/whatsapp\/\+?5491198765432$/);
  });

  test("reservas y emails: duración por local y resumen diario apagable; persiste tras recargar", async ({ page }) => {
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
    await page.goto("/admin/configuracion");

    const duracion = page.getByLabel("Duración de cada reserva (minutos)");
    const diario = page.getByRole("switch", { name: "Resumen diario" });
    await expect(duracion).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("switch", { name: "Resumen semanal" })).toBeVisible();

    const valorPrevio = (await duracion.inputValue()) || "120";
    // distinto del actual, por si una corrida anterior quedó a mitad de camino en 90
    const valorNuevo = valorPrevio === "90" ? "95" : "90";

    // Fuera de rango: el form no deja guardar.
    await duracion.fill("10");
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    await expect(page.getByText(/número entero de 15 a 480/i)).toBeVisible();

    const estabaDiario = await diario.isChecked();
    await duracion.fill(valorNuevo);
    await diario.click();
    await guardar(page);

    await page.reload();
    await expect(page.getByLabel("Duración de cada reserva (minutos)")).toHaveValue(valorNuevo, { timeout: 15_000 });
    await expect(page.getByRole("switch", { name: "Resumen diario" })).toBeChecked({ checked: !estabaDiario });

    // Deja todo como estaba para las próximas corridas.
    await page.getByLabel("Duración de cada reserva (minutos)").fill(valorPrevio);
    await page.getByRole("switch", { name: "Resumen diario" }).click();
    await guardar(page);
  });

  test("plan BÁSICO: la opción de Reservas está deshabilitada", async ({ page }) => {
    await login(page, CUENTAS.adminCentro, /\/admin\/dashboard/);
    await page.goto("/admin/configuracion");
    await expect(page.getByText(/reservas de mesa.*requiere plan/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel(/reservas de mesa/i)).toBeDisabled();
  });
});
