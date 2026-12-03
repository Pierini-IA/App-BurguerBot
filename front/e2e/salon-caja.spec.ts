import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, CUENTAS, asegurarUsuario, authHeaders, login, uniq } from "./helpers";

/**
 * Flujos nuevos de la demo contra el backend real (ADR-019 a ADR-023): abrir y cerrar la caja,
 * la comanda del mozo que entra a cocina y el cobro de la mesa.
 *
 * Para no tocar el local de la demo (Recoleta, que puede tener una caja abierta, mesas ocupadas
 * y el PIN del mozo puesto), la caja se prueba en Centro y el salón en Palermo. Los tests no
 * suponen una base virgen: si la caja ya estaba abierta la cierran antes y la vuelven a abrir al
 * final, y usan la primera mesa libre que encuentran. Lo que crean lo anulan al terminar.
 */

type MesaApi = {
  id: number;
  numero: number;
  estado: "LIBRE" | "OCUPADA" | "CUENTA_PEDIDA";
  total: number;
  comandasDetalle?: Array<{ id: number; estado: string }>;
};

const pesos = (n: number) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n);

// --- Caja -------------------------------------------------------------------

const ADMIN_CAJA = CUENTAS.adminCentro;

async function cajaActual(request: APIRequestContext, headers: Record<string, string>) {
  const res = await request.get(`${API}/caja/actual`, { headers });
  expect([200, 204], `caja actual (status ${res.status()})`).toContain(res.status());
  return res.status() === 204 ? null : ((await res.json()) as { montoInicial: number; efectivoEsperado: number });
}

test.describe("Caja con backend", () => {
  let montoPrevio: number | null = null;

  test.beforeEach(async ({ request }) => {
    // Si quedó una caja abierta (otra corrida o la demo), se cierra sin diferencia para arrancar.
    const headers = await authHeaders(request, ADMIN_CAJA);
    const abierta = await cajaActual(request, headers);
    montoPrevio = abierta ? Number(abierta.montoInicial) : null;
    if (abierta) {
      const res = await request.post(`${API}/caja/cerrar`, {
        headers,
        data: { efectivoContado: Number(abierta.efectivoEsperado), observaciones: "Cierre automático del test E2E" },
      });
      expect(res.ok(), `cerrar la caja previa (status ${res.status()})`).toBeTruthy();
    }
  });

  test.afterEach(async ({ request }) => {
    const headers = await authHeaders(request, ADMIN_CAJA);
    // Si el test falló con la caja abierta, se cierra; si estaba abierta antes, se reabre.
    const abierta = await cajaActual(request, headers);
    if (abierta) {
      await request.post(`${API}/caja/cerrar`, {
        headers,
        data: { efectivoContado: Number(abierta.efectivoEsperado), observaciones: "Cierre automático del test E2E" },
      });
    }
    if (montoPrevio !== null) {
      await request.post(`${API}/caja/abrir`, { headers, data: { montoInicial: montoPrevio } });
    }
  });

  test("el admin abre la caja, registra un egreso y la cierra con faltante", async ({ page }) => {
    await login(page, ADMIN_CAJA, /\/admin\/dashboard/);
    await page.goto("/admin/caja");

    const sinAbrir = page.getByTestId("caja-sin-abrir");
    await expect(sinAbrir).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Monto inicial en efectivo").fill("10.000");
    await page.getByRole("button", { name: "Abrir caja" }).click();

    await expect(page.getByTestId("caja-abierta")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("caja-apertura")).toContainText(ADMIN_CAJA.username);
    // turno nuevo: todavía sin ventas, el esperado es el monto inicial
    await expect(page.getByTestId("caja-esperado")).toContainText(/\$\s?10\.000/);

    const concepto = `Proveedor E2E ${uniq()}`;
    await page.getByRole("button", { name: "Registrar egreso" }).click();
    const egreso = page.getByRole("dialog", { name: "Registrar egreso" });
    await egreso.getByLabel("Monto en pesos").fill("1.500");
    await egreso.getByLabel("Concepto").fill(concepto);
    await egreso.getByRole("button", { name: "Registrar egreso" }).click();
    await expect(egreso).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId("lista-movimientos")).toContainText(concepto);
    await expect(page.getByTestId("caja-esperado")).toContainText(/\$\s?8\.500/);

    await page.getByRole("button", { name: "Cerrar caja" }).click();
    const cierre = page.getByRole("dialog", { name: "Cerrar caja" });
    await expect(cierre.getByTestId("cierre-esperado")).toHaveText(/\$\s?8\.500/);
    await cierre.getByLabel("Efectivo contado").fill("8.000");
    await expect(cierre.getByTestId("cierre-diferencia")).toHaveText(/Faltante \$\s?500/);
    await cierre.getByRole("button", { name: "Confirmar cierre" }).click();
    await expect(cierre).toBeHidden({ timeout: 15_000 });

    // arqueo guardado en el backend y listo para el turno siguiente
    await expect(page.getByTestId("caja-cerrada").getByTestId("arqueo-diferencia")).toHaveText(/Faltante \$\s?500/);
    await expect(page.getByTestId("caja-sin-abrir")).toBeVisible();
  });
});

// --- Salón: comanda y cobro -------------------------------------------------

const MOZO = CUENTAS.mozoPalermo;

/** Comandas que abrió el test, para anularlas si el test no llegó a cobrarlas. */
const comandasAbiertas: Array<{ mesaId: number; pedidoId: number }> = [];

async function mesaLibre(request: APIRequestContext, headers: Record<string, string>) {
  const res = await request.get(`${API}/salon/mesas`, { headers });
  expect(res.ok(), `listar mesas (status ${res.status()})`).toBeTruthy();
  const libre = ((await res.json()) as MesaApi[]).find((m) => m.estado === "LIBRE");
  expect(libre, "hay al menos una mesa libre en Palermo (liberá alguna si están todas ocupadas)").toBeTruthy();
  return libre!;
}

async function detalleMesa(request: APIRequestContext, headers: Record<string, string>, mesaId: number) {
  const res = await request.get(`${API}/salon/mesas/${mesaId}`, { headers });
  expect(res.ok(), `detalle de la mesa (status ${res.status()})`).toBeTruthy();
  return (await res.json()) as MesaApi;
}

test.describe("Salón con backend", () => {
  // la pantalla del mozo está pensada para el celular
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeAll(async ({ request }) => {
    await asegurarUsuario(request, MOZO, "ROLE_MOZO");
  });

  test.afterEach(async ({ request }) => {
    // Anula lo que quedó abierto (si era la única comanda, la mesa vuelve a estar libre).
    const headers = await authHeaders(request, MOZO);
    for (const { mesaId, pedidoId } of comandasAbiertas.splice(0)) {
      await request
        .post(`${API}/salon/mesas/${mesaId}/comandas/${pedidoId}/cancelar`, { headers })
        .catch(() => undefined);
    }
  });

  test("el mozo abre una mesa libre y la comanda entra a cocina", async ({ page, request }) => {
    const headers = await authHeaders(request, MOZO);
    const mesa = await mesaLibre(request, headers);

    await login(page, MOZO, /\/mozo/);
    await page.getByTestId(`mesa-${mesa.numero}`).click({ timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`mesa=${mesa.id}&cargar=1`));

    await page.getByRole("button", { name: /^Agregar / }).first().click({ timeout: 15_000 });
    await page.getByRole("button", { name: /Revisar comanda/ }).click();
    const hoja = page.getByRole("dialog", { name: `Comanda de la mesa ${mesa.numero}` });
    await hoja.getByRole("button", { name: "Enviar a cocina" }).click();

    await expect(page.getByText(`Comanda de la mesa ${mesa.numero} enviada a cocina`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(new RegExp(`/mozo\\?mesa=${mesa.id}$`));
    await expect(page.getByTestId("estado-mesa")).toHaveText("Ocupada");

    // en el backend: la mesa quedó abierta con la comanda, y la cocina la ve entre los activos
    const detalle = await detalleMesa(request, headers, mesa.id);
    expect(detalle.estado).toBe("OCUPADA");
    expect(detalle.comandasDetalle?.length ?? 0).toBeGreaterThan(0);
    for (const c of detalle.comandasDetalle ?? []) comandasAbiertas.push({ mesaId: mesa.id, pedidoId: c.id });
    await expect(page.getByTestId(`comanda-${detalle.comandasDetalle![0].id}`)).toBeVisible();

    const cocina = await request.get(`${API}/cocina/pedidos`, { headers: await authHeaders(request, CUENTAS.cocinaPalermo) });
    expect(cocina.ok(), `pedidos de cocina (status ${cocina.status()})`).toBeTruthy();
    const activos = ((await cocina.json()) as Array<{ id: number }>).map((p) => p.id);
    expect(activos).toContain(detalle.comandasDetalle![0].id);
  });

  test("el mozo cobra la mesa y queda libre", async ({ page, request }) => {
    const headers = await authHeaders(request, MOZO);
    const mesa = await mesaLibre(request, headers);

    // Preparación por API: una comanda de un producto disponible del menú de Palermo.
    const prods = await request.get(`${API}/admin/productos`, { headers: await authHeaders(request, CUENTAS.adminPalermo) });
    expect(prods.ok(), `listar productos (status ${prods.status()})`).toBeTruthy();
    const producto = ((await prods.json()) as Array<{ id: number; estaAgotado?: boolean; esExtra?: boolean }>).find(
      (p) => !p.estaAgotado && !p.esExtra
    );
    expect(producto, "hay un producto disponible en Palermo").toBeTruthy();
    const creada = await request.post(`${API}/salon/mesas/${mesa.id}/comandas`, {
      headers,
      data: {
        requestId: `e2e-${Date.now()}-${uniq()}`,
        comensales: 2,
        items: [{ productoId: producto!.id, cantidad: 1, extrasIds: [] }],
      },
    });
    expect(creada.ok(), `crear comanda (status ${creada.status()})`).toBeTruthy();
    const abierta = await detalleMesa(request, headers, mesa.id);
    for (const c of abierta.comandasDetalle ?? []) comandasAbiertas.push({ mesaId: mesa.id, pedidoId: c.id });
    const total = Number(abierta.total);
    expect(total).toBeGreaterThan(0);

    await login(page, MOZO, /\/mozo/);
    await expect(page.getByTestId(`mesa-${mesa.numero}`)).toHaveAttribute("data-estado", "OCUPADA", { timeout: 20_000 });
    await page.getByTestId(`mesa-${mesa.numero}`).click();
    await expect(page.getByTestId("total-mesa")).toContainText(pesos(total));

    await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("button", { name: "Cobrar", exact: true }).click();
    const cobro = page.getByRole("dialog", { name: `Cobrar mesa ${mesa.numero}` });
    await expect(cobro.getByTestId("cobro-total")).toContainText(pesos(total));
    await cobro.getByRole("radio", { name: "Efectivo", exact: true }).click();
    await cobro.getByRole("button", { name: "Cobrar y liberar la mesa" }).click();

    await expect(page.getByText(new RegExp(`Mesa ${mesa.numero} cobrada`))).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/mozo$/);
    await expect(page.getByTestId(`mesa-${mesa.numero}`)).toHaveAttribute("data-estado", "LIBRE");

    // en el backend la mesa quedó libre y sin comandas abiertas
    const despues = await detalleMesa(request, headers, mesa.id);
    expect(despues.estado).toBe("LIBRE");
    expect(despues.comandasDetalle ?? []).toHaveLength(0);
    comandasAbiertas.splice(0); // ya cobradas: no hay nada que anular
  });
});
