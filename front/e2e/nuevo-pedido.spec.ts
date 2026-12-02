import { test, expect, type Page } from "@playwright/test";
import { API, CUENTAS, login, tokenApi, uniq, vigilarConsola, assertSinErrores } from "./helpers";

/**
 * Alta manual de pedidos desde el panel (H-B1 de docs/PRUEBAS-LOCALES.md): sin bot ni API,
 * el mostrador carga un pedido y la cocina lo ve entrar por WebSocket, sin recargar.
 */

const MOSTRADOR = CUENTAS.mostradorRecoleta;
const COCINA = CUENTAS.cocinaRecoleta;

function columna(page: Page, nombre: RegExp) {
  return page.getByRole("region", { name: nombre });
}

/** El usuario MOSTRADOR viene en el seed; si la base es anterior, se crea (400 = ya existe). */
test.beforeAll(async ({ request }) => {
  const token = await tokenApi(request, CUENTAS.superadmin);
  const res = await request.post(`${API}/superadmin/usuarios`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      username: MOSTRADOR.username,
      password: MOSTRADOR.password,
      rol: "ROLE_MOSTRADOR",
      telefonoLocal: MOSTRADOR.tel,
    },
  });
  expect([200, 201, 400]).toContain(res.status());
});

test("MOSTRADOR carga un pedido a mano y la cocina lo ve aparecer sin recargar", async ({ page, browser }) => {
  const errores = vigilarConsola(page);

  // Cocina abierta en otro navegador antes de cargar el pedido.
  const ctxCocina = await browser.newContext();
  const cocina = await ctxCocina.newPage();
  await login(cocina, COCINA, /\/cocina/);
  await expect(cocina.getByText("en vivo", { exact: true })).toBeVisible({ timeout: 20_000 });

  await login(page, MOSTRADOR, /\/mostrador/);
  await page.getByRole("button", { name: "Nuevo pedido" }).click();
  const dialogo = page.getByRole("dialog", { name: "Nuevo pedido" });
  await expect(dialogo).toBeVisible();

  // Primer producto del menú, dos unidades.
  const agregar = dialogo.getByRole("button", { name: /^Agregar / }).first();
  await expect(agregar).toBeVisible({ timeout: 15_000 });
  await agregar.click();
  await dialogo.getByRole("button", { name: /^Sumar una unidad de / }).first().click();
  await expect(dialogo.getByLabel(/^Cantidad de /).first()).toHaveText("2");
  await expect(dialogo.getByTestId("np-total")).not.toHaveText(/\$\s*0$/);

  // Delivery sin dirección: no deja confirmar.
  const delivery = dialogo.getByRole("radio", { name: "Delivery" });
  if (await delivery.isEnabled()) {
    await delivery.click();
    await dialogo.getByRole("button", { name: "Confirmar pedido" }).click();
    await expect(dialogo.getByRole("alert")).toContainText(/dirección/i);
  }

  const nombre = `Mostrador E2E ${uniq()}`;
  await dialogo.getByRole("radio", { name: "Para retirar" }).click();
  await dialogo.getByLabel("Medio de pago").selectOption("EFECTIVO");
  await dialogo.getByLabel("Nombre del cliente").fill(nombre);
  await dialogo.getByRole("button", { name: "Confirmar pedido" }).click();

  const toast = page.getByText(/Pedido #\d+ cargado/);
  await expect(toast).toBeVisible({ timeout: 15_000 });
  await expect(dialogo).toHaveCount(0);
  const id = Number((await toast.textContent())!.match(/#(\d+)/)![1]);

  // Mostrador: entra en "En cocina" por WebSocket.
  await expect(columna(page, /en cocina/i).getByTestId(`pedido-${id}`)).toBeVisible({ timeout: 15_000 });

  // Cocina: aparece en "Nuevos" sin recargar, con el nombre cargado.
  const card = columna(cocina, /^nuevos/i).getByTestId(`pedido-${id}`);
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText(nombre);

  await ctxCocina.close();
  await assertSinErrores(errores);
});

test("COCINA no ve el botón de nuevo pedido en el mostrador", async ({ page }) => {
  await login(page, COCINA, /\/cocina/);
  await page.goto("/mostrador");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Nuevo pedido" })).toHaveCount(0);
});

test("ADMIN abre el alta desde Pedidos", async ({ page }) => {
  await login(page, CUENTAS.adminRecoleta, /\/admin/);
  await page.goto("/admin/pedidos");
  await page.getByRole("button", { name: "Nuevo pedido" }).click();
  const dialogo = page.getByRole("dialog", { name: "Nuevo pedido" });
  await expect(dialogo.getByRole("button", { name: /^Agregar / }).first()).toBeVisible({ timeout: 15_000 });
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
});
