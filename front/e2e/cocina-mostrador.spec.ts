import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { API, CUENTAS, login, seedPedido, tokenApi, vigilarConsola, assertSinErrores } from "./helpers";

/** Espía de `window.print` que instala el test para capturar la comanda impresa. */
type PrintSpy = { __print: { calls: number; comanda: string } };

/** Usuario MOSTRADOR del local Recoleta (el seed no trae uno): se crea por API si falta. */
const MOSTRADOR_RECOLETA = {
  username: "mostrador_recoleta_e2e",
  password: "Mostrador123!",
  tel: CUENTAS.cocinaRecoleta.tel,
};

async function asegurarMostrador(request: APIRequestContext) {
  const token = await tokenApi(request, CUENTAS.superadmin);
  const res = await request.post(`${API}/superadmin/usuarios`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      username: MOSTRADOR_RECOLETA.username,
      password: MOSTRADOR_RECOLETA.password,
      rol: "ROLE_MOSTRADOR",
      telefonoLocal: MOSTRADOR_RECOLETA.tel,
    },
  });
  // 400 = ya existe (corrida anterior contra la misma base)
  expect([200, 201, 400], `crear usuario mostrador (status ${res.status()})`).toContain(res.status());
}

/** Avanza un pedido por API como ADMIN del local (para preparar el escenario). */
async function avanzarComoAdmin(request: APIRequestContext, id: number, pasos: string[]) {
  const token = await tokenApi(request, CUENTAS.adminRecoleta);
  for (const paso of pasos) {
    const res = await request.post(`${API}/cocina/pedidos/${id}/${paso}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok(), `${paso} (status ${res.status()})`).toBeTruthy();
  }
}

function columna(page: Page, nombre: RegExp) {
  return page.getByRole("region", { name: nombre });
}

test.describe("Cocina", () => {
  test("COCINA empieza y marca listo; no ve entregar ni cancelar", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta);

    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    const card = page.getByTestId(`pedido-${pedido.id}`);
    await expect(columna(page, /^nuevos/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByRole("button", { name: /cancelar/i })).toHaveCount(0);

    await card.getByRole("button", { name: /empezar/i }).click();
    await expect(columna(page, /en preparación/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 10_000 });

    await card.getByRole("button", { name: /marcar listo/i }).click();
    await expect(columna(page, /^listos/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 10_000 });
    // ADR-007: entregar es de MOSTRADOR/ADMIN
    await expect(card.getByRole("button")).toHaveCount(0);

    await assertSinErrores(errores);
  });

  test("los botones de acción miden al menos 56 px y se operan con teclado", async ({ page, request }) => {
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta);
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    const boton = page.getByTestId(`pedido-${pedido.id}`).getByRole("button", { name: /empezar/i });
    await expect(boton).toBeVisible({ timeout: 15_000 });

    const caja = await boton.boundingBox();
    expect(caja!.height).toBeGreaterThanOrEqual(56);

    await boton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId(`pedido-${pedido.id}`).getByRole("button", { name: /marcar listo/i })).toBeVisible({
      timeout: 10_000,
    });
  });

  test("403 y 409 del backend: toast claro y el tablero sigue funcionando", async ({ page, request }) => {
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta);
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    const card = page.getByTestId(`pedido-${pedido.id}`);
    await expect(card).toBeVisible({ timeout: 15_000 });

    await page.route(`**/cocina/pedidos/${pedido.id}/iniciar-preparacion**`, (route) =>
      route.fulfill({ status: 403, json: { message: "Solo SUPERADMIN, ADMIN, COCINA pueden hacer este cambio" } })
    );
    await card.getByRole("button", { name: /empezar/i }).click();
    await expect(page.getByText(/no puede hacer este cambio sobre el pedido #\d+/i)).toBeVisible({ timeout: 10_000 });
    await expect(card.getByRole("button", { name: /empezar/i })).toBeEnabled();

    await page.unroute(`**/cocina/pedidos/${pedido.id}/iniciar-preparacion**`);
    await page.route(`**/cocina/pedidos/${pedido.id}/iniciar-preparacion**`, (route) =>
      route.fulfill({ status: 409, json: { message: "Transición inválida" } })
    );
    await card.getByRole("button", { name: /empezar/i }).click();
    await expect(page.getByText(/ya cambió de estado/i)).toBeVisible({ timeout: 10_000 });

    // sin el mock, la misma acción anda: el tablero no quedó roto
    await page.unroute(`**/cocina/pedidos/${pedido.id}/iniciar-preparacion**`);
    await card.getByRole("button", { name: /empezar/i }).click();
    await expect(card.getByRole("button", { name: /marcar listo/i })).toBeVisible({ timeout: 10_000 });
  });

  test("ADMIN cancela con confirmación", async ({ page, request }) => {
    const pedido = await seedPedido(request, CUENTAS.adminRecoleta);
    await login(page, CUENTAS.adminRecoleta, /\/admin/);
    await page.goto("/cocina");
    const card = page.getByTestId(`pedido-${pedido.id}`);
    await expect(card).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: /cancelar pedido/i }).click();
    const dialogo = page.getByRole("alertdialog");
    await expect(dialogo).toContainText(`#${pedido.id}`);
    // el foco arranca en "Volver": Enter no cancela
    await page.keyboard.press("Enter");
    await expect(dialogo).toHaveCount(0);
    await expect(card).toBeVisible();

    await card.getByRole("button", { name: /cancelar pedido/i }).click();
    await page.getByRole("button", { name: /sí, cancelar pedido/i }).click();
    await expect(card).toHaveCount(0, { timeout: 10_000 });
  });

  test("tiempo real: el WebSocket conecta y un pedido nuevo aparece sin recargar", async ({ page, request }) => {
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    await expect(page.getByText(/en cola/i).first()).toBeVisible({ timeout: 15_000 });

    // el indicador de la barra debe pasar a "en vivo" (STOMP conectado, no el fallback de polling)
    await expect(page.getByText(/^en vivo$/i)).toBeVisible({ timeout: 15_000 });

    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta);

    // sin page.reload(): entra por WebSocket
    await expect(page.getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 15_000 });
  });

  test("la preferencia de sonido se persiste", async ({ page }) => {
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    const btn = page.getByRole("button", { name: /silenciar avisos|activar avisos/i });
    await expect(btn).toBeVisible({ timeout: 15_000 });
    const eraSilenciar = (await btn.getAttribute("aria-label"))!.includes("Silenciar");

    await btn.click();
    await expect(btn).toHaveAttribute("aria-label", eraSilenciar ? /activar/i : /silenciar/i);

    await page.reload();
    await expect(page.getByRole("button", { name: /silenciar avisos|activar avisos/i })).toHaveAttribute(
      "aria-label",
      eraSilenciar ? /activar/i : /silenciar/i,
      { timeout: 15_000 }
    );
  });
});

test.describe("Mostrador", () => {
  test.beforeAll(async ({ request }) => {
    await asegurarMostrador(request);
  });

  test("MOSTRADOR: delivery listo → en camino (sobrevive a recargar) → entregado", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta, { modalidad: "DELIVERY" });

    await login(page, MOSTRADOR_RECOLETA, /\/mostrador/);
    const card = page.getByTestId(`pedido-${pedido.id}`);

    // en cocina: el mostrador lo ve pero no lo puede mover
    await expect(columna(page, /en cocina/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByRole("button", { name: /empezar|marcar listo|cancelar/i })).toHaveCount(0);

    await avanzarComoAdmin(request, pedido.id, ["iniciar-preparacion", "marcar-listo"]);
    await expect(columna(page, /listos para entregar/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(card.getByRole("button", { name: /cancelar/i })).toHaveCount(0);

    await card.getByRole("button", { name: /marcar en camino/i }).click();
    await expect(columna(page, /en camino/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 10_000 });

    await page.reload();
    await expect(columna(page, /en camino/i).getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: /entregar/i }).click();
    await expect(card).toHaveCount(0, { timeout: 10_000 });

    await assertSinErrores(errores);
  });

  test("la comanda se imprime con los datos del pedido", async ({ page, request }) => {
    const errores = vigilarConsola(page);
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta, { modalidad: "RETIRAR" });

    // interceptar window.print y capturar el contenido de la comanda en ese instante
    await page.addInitScript(() => {
      (window as unknown as PrintSpy).__print = { calls: 0, comanda: "" };
      window.print = () => {
        (window as unknown as PrintSpy).__print.calls++;
        (window as unknown as PrintSpy).__print.comanda = document.querySelector(".comanda-print")?.textContent ?? "";
      };
    });

    await login(page, MOSTRADOR_RECOLETA, /\/mostrador/);
    const card = page.getByTestId(`pedido-${pedido.id}`);
    await expect(card.getByRole("heading", { name: `#${pedido.id}`, exact: true })).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: /imprimir/i }).click();

    await expect
      .poll(() => page.evaluate(() => (window as unknown as PrintSpy).__print.calls), { timeout: 10_000 })
      .toBeGreaterThan(0);
    const comanda: string = await page.evaluate(() => (window as unknown as PrintSpy).__print.comanda);
    expect(comanda).toContain(`PEDIDO #${pedido.id}`);
    expect(comanda).toContain("TOTAL");

    await assertSinErrores(errores);
  });

  test("COCINA en mostrador solo mira: sin acciones ni impresión", async ({ page, request }) => {
    const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta, { modalidad: "RETIRAR" });
    await avanzarComoAdmin(request, pedido.id, ["iniciar-preparacion", "marcar-listo"]);
    await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
    await page.goto("/mostrador");
    const card = page.getByTestId(`pedido-${pedido.id}`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByRole("button")).toHaveCount(0);
  });
});

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function auditar(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  const resumen = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`
  );
  expect(resumen, `violaciones de axe:\n${resumen.join("\n")}`).toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accesibilidad AA de cocina y mostrador — modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test.beforeAll(async ({ request }) => {
      await asegurarMostrador(request);
    });

    test("cocina con pedidos en todas las columnas", async ({ page, request }) => {
      const nuevo = await seedPedido(request, CUENTAS.cocinaRecoleta, { modalidad: "DELIVERY" });
      const enPrep = await seedPedido(request, CUENTAS.cocinaRecoleta);
      const listo = await seedPedido(request, CUENTAS.cocinaRecoleta);
      await avanzarComoAdmin(request, enPrep.id, ["iniciar-preparacion"]);
      await avanzarComoAdmin(request, listo.id, ["iniciar-preparacion", "marcar-listo"]);

      await login(page, CUENTAS.cocinaRecoleta, /\/cocina/);
      await expect(page.getByTestId(`pedido-${nuevo.id}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });

    test("mostrador con un delivery listo y el diálogo de cancelar del admin", async ({ page, request }) => {
      const pedido = await seedPedido(request, CUENTAS.cocinaRecoleta, { modalidad: "DELIVERY" });
      await avanzarComoAdmin(request, pedido.id, ["iniciar-preparacion", "marcar-listo"]);

      await login(page, MOSTRADOR_RECOLETA, /\/mostrador/);
      await expect(page.getByTestId(`pedido-${pedido.id}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);

      const otro = await seedPedido(request, CUENTAS.adminRecoleta);
      await login(page, CUENTAS.adminRecoleta, /\/admin/);
      await page.goto("/mostrador");
      await page.getByTestId(`pedido-${otro.id}`).getByRole("button", { name: /cancelar pedido/i }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await auditar(page);
    });
  });
}
