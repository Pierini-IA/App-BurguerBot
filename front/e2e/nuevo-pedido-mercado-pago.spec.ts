import { test, expect, type Page } from "@playwright/test";
import { auditar } from "./axe";
import { MANEJADA, pedidoDemo, responderJson, sesionSimulada, simularApi } from "./api-simulada";

/**
 * Alta manual de pedidos con Mercado Pago (ADR-021), con la API simulada (proyecto
 * `sin-backend`). Mercado Pago se ofrece solo si `GET /local/mercado-pago/disponible` dice
 * `activo`; al confirmar, el diálogo muestra el link de pago para copiarlo y avisa que el cobro
 * queda pendiente hasta el webhook. Si el alta no trae link, se puede reintentar.
 */

const LINK = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-e2e";
const OPCION_MP = "Mercado Pago (link de pago)";

const MENU = {
  local: { nombre: "Dio Gourmet Recoleta" },
  categorias: [
    {
      id: 1,
      nombre: "Hamburguesas",
      productos: [
        { id: 1, nombre: "Clásica", precio: 6500, disponible: true, estaAgotado: false, esExtra: false, extrasDisponibles: [] },
      ],
    },
  ],
  modalidadesPermitidas: ["RETIRAR", "DELIVERY"],
  costoEnvio: 1500,
};

interface Opciones {
  /** Respuesta de `/local/mercado-pago/disponible`; `"error"` = 500. */
  disponible: boolean | "error";
  /** El alta devuelve el link (true) o viene sin link porque Mercado Pago falló (false). */
  linkEnAlta?: boolean;
}

async function abrirAlta(page: Page, { disponible, linkEnAlta = true }: Opciones) {
  const altas: Array<Record<string, unknown>> = [];
  const reintentos: string[] = [];
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    rutas: async ({ path, metodo, route }) => {
      if (path === "/local/mercado-pago/disponible") {
        if (disponible === "error") {
          await responderJson(route, { message: "Error interno" }, 500);
          return MANEJADA;
        }
        return { activo: disponible };
      }
      if (metodo === "GET" && path.startsWith("/menu/")) return MENU;
      if (metodo === "POST" && path === "/local/pedido") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        altas.push(body);
        const conMp = body.medioPago === "MERCADO_PAGO";
        await responderJson(
          route,
          pedidoDemo(900, "PENDIENTE", {
            medioPago: body.medioPago,
            estadoPago: "PENDIENTE",
            total: 6500,
            linkPago: conMp && linkEnAlta ? LINK : null,
          }),
          201
        );
        return MANEJADA;
      }
      if (metodo === "POST" && path === "/local/pedidos/900/link-pago") {
        reintentos.push(path);
        return { linkPago: LINK };
      }
      return undefined;
    },
  });
  await page.goto("/admin/pedidos");
  await page.getByRole("button", { name: "Nuevo pedido" }).click();
  const dialogo = page.getByRole("dialog", { name: "Nuevo pedido" });
  await expect(dialogo.getByRole("button", { name: "Agregar Clásica" })).toBeVisible({ timeout: 20_000 });
  return { dialogo, altas, reintentos };
}

test.describe("Nuevo pedido — Mercado Pago", () => {
  test("sin Mercado Pago conectado no se ofrece y el alta cierra como siempre", async ({ page }) => {
    const { dialogo, altas } = await abrirAlta(page, { disponible: false });
    const medio = dialogo.getByLabel("Medio de pago");

    await expect(medio.locator("option")).toHaveCount(5);
    await expect(medio.locator("option", { hasText: OPCION_MP })).toHaveCount(0);

    await dialogo.getByRole("button", { name: "Agregar Clásica" }).click();
    await medio.selectOption("EFECTIVO");
    await dialogo.getByRole("button", { name: "Confirmar pedido" }).click();

    await expect(page.getByText(/Pedido #900 cargado/)).toBeVisible();
    await expect(dialogo).toHaveCount(0);
    expect(altas).toHaveLength(1);
    expect(altas[0].medioPago).toBe("EFECTIVO");
  });

  test("si no se puede consultar Mercado Pago, tampoco se ofrece", async ({ page }) => {
    const { dialogo } = await abrirAlta(page, { disponible: "error" });
    await expect(dialogo.getByLabel("Medio de pago").locator("option", { hasText: OPCION_MP })).toHaveCount(0);
  });

  test("con Mercado Pago activo: genera el link, lo copia y avisa que el cobro queda pendiente", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const { dialogo, altas } = await abrirAlta(page, { disponible: true });
    const medio = dialogo.getByLabel("Medio de pago");

    await expect(medio.locator("option", { hasText: OPCION_MP })).toHaveCount(1);
    await dialogo.getByRole("button", { name: "Agregar Clásica" }).click();
    await medio.selectOption("MERCADO_PAGO");
    // la ayuda queda asociada al select
    await expect(medio).toHaveAccessibleDescription(/link de Mercado Pago/);
    await dialogo.getByRole("button", { name: "Confirmar pedido" }).click();

    // El diálogo sigue abierto con el link: no se cierra hasta que el operador termina.
    await expect(dialogo).toContainText("Pedido #900 cargado");
    expect(altas).toHaveLength(1);
    expect(altas[0].medioPago).toBe("MERCADO_PAGO");
    await expect(dialogo.getByTestId("pago-mercado-pago")).toHaveText(/Mercado Pago · Pendiente/);
    await expect(dialogo.getByText(/El cobro queda pendiente/)).toBeVisible();
    await expect(dialogo.getByLabel("Link de pago")).toHaveValue(LINK);

    const copiar = dialogo.getByRole("button", { name: "Copiar link de pago" });
    await expect(copiar).toBeFocused();
    await auditar(page, { include: '[role="dialog"]', contexto: "el cobro con Mercado Pago del alta manual" });
    await copiar.click();
    await expect(dialogo.getByRole("button", { name: "Link copiado" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LINK);

    await dialogo.getByRole("button", { name: "Listo" }).click();
    await expect(dialogo).toHaveCount(0);

    // Al volver a abrir arranca de cero, con el formulario.
    await page.getByRole("button", { name: "Nuevo pedido" }).click();
    await expect(dialogo.getByRole("button", { name: "Confirmar pedido" })).toBeVisible();
    await expect(dialogo.getByLabel("Link de pago")).toHaveCount(0);
  });

  test("si Mercado Pago no devolvió el link, el pedido queda cargado y se puede reintentar", async ({ page }) => {
    const { dialogo, reintentos } = await abrirAlta(page, { disponible: true, linkEnAlta: false });

    await dialogo.getByRole("button", { name: "Agregar Clásica" }).click();
    await dialogo.getByLabel("Medio de pago").selectOption("MERCADO_PAGO");
    await dialogo.getByRole("button", { name: "Confirmar pedido" }).click();

    await expect(dialogo.getByRole("alert")).toContainText("No se pudo generar el link de pago");
    const reintentar = dialogo.getByRole("button", { name: "Reintentar link de pago" });
    await expect(reintentar).toBeFocused();
    await reintentar.click();

    await expect(dialogo.getByLabel("Link de pago")).toHaveValue(LINK);
    await expect(dialogo.getByRole("alert")).toHaveCount(0);
    expect(reintentos).toEqual(["/local/pedidos/900/link-pago"]);
  });
});
