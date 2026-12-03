import { test, expect, type Page } from "@playwright/test";
import { CORS, MANEJADA, responderJson, sesionSimulada, simularApi, type RolSimulado } from "./api-simulada";
import { auditar, ESQUEMAS, nombreEsquema } from "./axe";
import { diferenciaDe, leerMonto, leerMontoObligatorio, mediosConVentas, textoDiferencia, tipoDiferencia } from "../lib/caja/caja";
import type { Caja } from "../lib/api/caja";

/**
 * Caja (`/admin/caja` y la hoja del mostrador, ADR-022) con la API simulada (proyecto
 * `sin-backend`), a tamaño de celular: abrir, registrar un egreso, cerrar con faltante,
 * historial y accesibilidad.
 */

test.use({ viewport: { width: 375, height: 812 } });

// --- Caja simulada ----------------------------------------------------------

/** Ventas fijas del turno simulado: 2 en efectivo (15.000), 1 con débito (8.000), 1.000 de propinas. */
const VENTAS = [
  { medioPago: "EFECTIVO", cantidad: 2, total: 15000 },
  { medioPago: "TRANSFERENCIA", cantidad: 0, total: 0 },
  { medioPago: "TARJETA_DEBITO", cantidad: 1, total: 8000 },
  { medioPago: "TARJETA_CREDITO", cantidad: 0, total: 0 },
  { medioPago: "QR", cantidad: 0, total: 0 },
];

const haceHoras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const redondear = (n: number) => Math.round(n * 100) / 100;

function cajaAbierta(montoInicial: number, usuario = "admin_recoleta"): Caja {
  return {
    id: 50,
    abierta: true,
    abiertaEn: haceHoras(2),
    abiertaPor: usuario,
    montoInicial,
    cerradaEn: null,
    cerradaPor: null,
    efectivoContado: null,
    diferencia: null,
    observaciones: null,
    ventasPorMedio: VENTAS,
    totalVentas: 23000,
    propinas: 1000,
    ingresos: 0,
    egresos: 0,
    efectivoEsperado: montoInicial + 15000,
    pedidos: 3,
    movimientos: [],
  };
}

function recalcular(caja: Caja): Caja {
  const movimientos = caja.movimientos ?? [];
  const ingresos = redondear(movimientos.filter((m) => m.tipo === "INGRESO").reduce((s, m) => s + m.monto, 0));
  const egresos = redondear(movimientos.filter((m) => m.tipo === "EGRESO").reduce((s, m) => s + m.monto, 0));
  return { ...caja, ingresos, egresos, efectivoEsperado: redondear(caja.montoInicial + 15000 + ingresos - egresos) };
}

/** Dos turnos ya cerrados: uno con faltante y otro que coincidió. */
function historialInicial(): Caja[] {
  const base = cajaAbierta(5000);
  return [
    {
      ...base,
      id: 41,
      abierta: false,
      abiertaEn: haceHoras(30),
      cerradaEn: haceHoras(22),
      cerradaPor: "admin_recoleta",
      efectivoContado: 19500,
      diferencia: -500,
      efectivoEsperado: 20000,
      observaciones: "Faltó cambio",
      movimientos: undefined,
    },
    {
      ...base,
      id: 40,
      abierta: false,
      abiertaEn: haceHoras(54),
      cerradaEn: haceHoras(46),
      cerradaPor: "mostrador_recoleta",
      efectivoContado: 20000,
      diferencia: 0,
      efectivoEsperado: 20000,
      movimientos: undefined,
    },
  ];
}

interface Llamada {
  path: string;
  body: Record<string, unknown> | null;
}

async function abrirCaja(page: Page, opciones: { rol?: RolSimulado; abierta?: Caja | null; ruta?: string } = {}) {
  const rol = opciones.rol ?? "ROLE_ADMIN";
  let caja: Caja | null = opciones.abierta ?? null;
  const historial = historialInicial();
  const llamadas: Llamada[] = [];
  let siguienteMovimiento = 1;

  await sesionSimulada(page, rol);
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      if (!path.startsWith("/caja/")) return undefined;
      const body = metodo === "POST" ? ((route.request().postDataJSON() ?? null) as Record<string, unknown> | null) : null;
      if (metodo === "POST") llamadas.push({ path, body });

      if (path === "/caja/actual") {
        if (!caja) {
          void route.fulfill({ status: 204, headers: CORS });
          return MANEJADA;
        }
        return caja;
      }
      if (path === "/caja/abrir") {
        if (caja) {
          void responderJson(route, { status: 409, message: "Ya hay una caja abierta: cerrala antes de abrir otra" }, 409);
          return MANEJADA;
        }
        caja = cajaAbierta(Number(body?.montoInicial), rol === "ROLE_MOSTRADOR" ? "mostrador_recoleta" : "admin_recoleta");
        void responderJson(route, caja, 201);
        return MANEJADA;
      }
      if (path === "/caja/movimientos" && caja) {
        caja = recalcular({
          ...caja,
          movimientos: [
            ...(caja.movimientos ?? []),
            {
              id: siguienteMovimiento++,
              tipo: body?.tipo as "INGRESO" | "EGRESO",
              monto: Number(body?.monto),
              concepto: String(body?.concepto),
              creadoEn: new Date().toISOString(),
              creadoPor: "admin_recoleta",
            },
          ],
        });
        void responderJson(route, caja, 201);
        return MANEJADA;
      }
      if (path === "/caja/cerrar" && caja) {
        const contado = Number(body?.efectivoContado);
        const cerrada: Caja = {
          ...caja,
          abierta: false,
          cerradaEn: new Date().toISOString(),
          cerradaPor: "admin_recoleta",
          efectivoContado: contado,
          diferencia: redondear(contado - caja.efectivoEsperado),
          observaciones: (body?.observaciones as string | undefined) ?? null,
        };
        historial.unshift({ ...cerrada, movimientos: undefined });
        caja = null;
        return cerrada;
      }
      if (path === "/caja/historial") return historial;
      const detalle = path.match(/^\/caja\/(\d+)$/);
      if (detalle) {
        const c = historial.find((x) => x.id === Number(detalle[1]));
        if (!c) {
          void responderJson(route, { message: "Caja no encontrada" }, 404);
          return MANEJADA;
        }
        return {
          ...c,
          movimientos: [
            { id: 9, tipo: "EGRESO", monto: 2000, concepto: "Pago al proveedor de pan", creadoEn: c.abiertaEn, creadoPor: "admin_recoleta" },
          ],
        };
      }
      void responderJson(route, { message: "Sin caja abierta" }, 409);
      return MANEJADA;
    },
  });

  await page.goto(opciones.ruta ?? "/admin/caja");
  return { llamadas };
}

const sinScrollHorizontal = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);

// --- Flujo ------------------------------------------------------------------

test.describe("Caja — admin", () => {
  test("abre la caja, registra un egreso y cierra con faltante", async ({ page }) => {
    const { llamadas } = await abrirCaja(page);

    const abrir = page.getByTestId("caja-sin-abrir");
    await expect(abrir).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "No hay una caja abierta" })).toBeVisible();
    await sinScrollHorizontal(page);

    // un monto mal escrito no se manda
    await page.getByLabel("Monto inicial en efectivo").fill("diez mil");
    await page.getByRole("button", { name: "Abrir caja" }).click();
    await expect(abrir.getByRole("alert")).toContainText("efectivo");
    expect(llamadas).toHaveLength(0);

    await page.getByLabel("Monto inicial en efectivo").fill("10.000");
    await page.getByRole("button", { name: "Abrir caja" }).click();
    await expect(page.getByTestId("caja-abierta")).toBeVisible();
    expect(llamadas[0]).toEqual({ path: "/caja/abrir", body: { montoInicial: 10000 } });

    await expect(page.getByTestId("caja-apertura")).toContainText("admin_recoleta");
    await expect(page.getByTestId("caja-esperado")).toContainText(/\$\s?25\.000/);
    await expect(page.getByTestId("caja-ventas")).toContainText(/\$\s?23\.000/);
    await expect(page.getByTestId("caja-ventas")).toContainText("3 pedidos");
    await expect(page.getByTestId("caja-propinas")).toContainText(/\$\s?1\.000/);
    // solo los medios con ventas
    const medios = page.getByTestId("ventas-por-medio");
    await expect(medios).toContainText("Efectivo");
    await expect(medios).toContainText("Tarjeta de débito");
    await expect(medios).not.toContainText("Transferencia");
    await sinScrollHorizontal(page);

    // egreso con centavos
    await page.getByRole("button", { name: "Registrar egreso" }).click();
    const egreso = page.getByRole("dialog", { name: "Registrar egreso" });
    await egreso.getByLabel("Monto en pesos").fill("1.500,50");
    await egreso.getByLabel("Concepto").fill("Pago a proveedor");
    await egreso.getByRole("button", { name: "Registrar egreso" }).click();
    await expect(egreso).toBeHidden();
    expect(llamadas[1]).toEqual({
      path: "/caja/movimientos",
      body: { tipo: "EGRESO", monto: 1500.5, concepto: "Pago a proveedor" },
    });
    await expect(page.getByTestId("lista-movimientos")).toContainText("Pago a proveedor");
    await expect(page.getByTestId("lista-movimientos")).toContainText(/1\.500,50/);
    await expect(page.getByTestId("caja-esperado")).toContainText(/\$\s?23\.499,50/);

    // cierre: la diferencia se ve mientras se escribe
    await page.getByRole("button", { name: "Cerrar caja" }).click();
    const cierre = page.getByRole("dialog", { name: "Cerrar caja" });
    await expect(cierre.getByTestId("cierre-esperado")).toHaveText(/\$\s?23\.499,50/);
    const contado = cierre.getByLabel("Efectivo contado");
    await contado.fill("23.499,50");
    await expect(cierre.getByTestId("cierre-diferencia")).toHaveText("Coincide");
    await contado.fill("24.000");
    await expect(cierre.getByTestId("cierre-diferencia")).toHaveText(/Sobrante \$\s?500,50/);
    await contado.fill("23.000");
    const diferencia = cierre.getByTestId("cierre-diferencia").locator("[data-tipo]");
    await expect(diferencia).toHaveText(/Faltante \$\s?499,50/);
    await expect(diferencia).toHaveAttribute("data-tipo", "faltante");
    await expect(diferencia).toHaveClass(/text-destructive/);
    await cierre.getByLabel(/Observaciones/).fill("Se pagó un delivery en efectivo");
    await cierre.getByRole("button", { name: "Confirmar cierre" }).click();

    await expect(cierre).toBeHidden();
    expect(llamadas[2]).toEqual({
      path: "/caja/cerrar",
      body: { efectivoContado: 23000, observaciones: "Se pagó un delivery en efectivo" },
    });
    const cerrada = page.getByTestId("caja-cerrada");
    await expect(cerrada.getByTestId("arqueo-diferencia")).toHaveText(/Faltante \$\s?499,50/);
    await expect(cerrada).toContainText("Se pagó un delivery en efectivo");
    // y se puede abrir el turno siguiente
    await expect(page.getByTestId("caja-sin-abrir")).toBeVisible();
    await sinScrollHorizontal(page);
  });

  test("historial: turnos cerrados con su diferencia y el detalle con movimientos", async ({ page }) => {
    await abrirCaja(page, { abierta: cajaAbierta(10000) });
    await expect(page.getByTestId("caja-abierta")).toBeVisible({ timeout: 30_000 });

    await page.getByRole("tab", { name: "Historial" }).click();
    await expect(page.getByRole("tab", { name: "Historial" })).toHaveAttribute("aria-selected", "true");
    const tabla = page.getByRole("table", { name: "Cajas cerradas" });
    await expect(tabla.getByRole("row")).toHaveCount(3);
    await expect(page.getByTestId("historial-caja-41")).toContainText(/Faltante \$\s?500/);
    await expect(page.getByTestId("historial-caja-40")).toContainText("Coincide");
    await sinScrollHorizontal(page);

    await page.getByTestId("historial-caja-41").click();
    const detalle = page.getByRole("dialog", { name: "Detalle de la caja" });
    await expect(detalle.getByTestId("arqueo-diferencia")).toHaveText(/Faltante \$\s?500/);
    await expect(detalle).toContainText("Faltó cambio");
    await expect(detalle.getByTestId("lista-movimientos")).toContainText("Pago al proveedor de pan");
  });
});

test.describe("Caja — mostrador", () => {
  test("el mostrador abre la caja desde su barra", async ({ page }) => {
    const { llamadas } = await abrirCaja(page, { rol: "ROLE_MOSTRADOR", ruta: "/mostrador" });

    await page.getByRole("button", { name: "Caja", exact: true }).click({ timeout: 30_000 });
    const hoja = page.getByRole("dialog", { name: "Caja" });
    await hoja.getByLabel("Monto inicial en efectivo").fill("5000");
    await hoja.getByRole("button", { name: "Abrir caja" }).click();
    await expect(hoja.getByTestId("caja-abierta")).toBeVisible();
    await expect(hoja.getByTestId("caja-apertura")).toContainText("mostrador_recoleta");
    expect(llamadas).toEqual([{ path: "/caja/abrir", body: { montoInicial: 5000 } }]);
    // el mostrador no tiene historial
    await expect(hoja.getByRole("tab", { name: "Historial" })).toHaveCount(0);

    await hoja.getByRole("button", { name: "Volver al tablero" }).click();
    await expect(hoja).toBeHidden();
  });

  test("cocina ve el mostrador sin el botón de caja", async ({ page }) => {
    await abrirCaja(page, { rol: "ROLE_COCINA", ruta: "/mostrador" });
    await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Caja", exact: true })).toHaveCount(0);
  });
});

for (const esquema of ESQUEMAS) {
  test.describe(`Caja — accesibilidad AA, modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema });

    test("sin caja, abierta, cierre e historial", async ({ page }) => {
      await abrirCaja(page);
      await expect(page.getByTestId("caja-sin-abrir")).toBeVisible({ timeout: 30_000 });
      await auditar(page, { contexto: "/admin/caja (sin caja)" });

      await page.getByLabel("Monto inicial en efectivo").fill("10000");
      await page.getByRole("button", { name: "Abrir caja" }).click();
      await expect(page.getByTestId("caja-abierta")).toBeVisible();
      // el aviso de "caja abierta" entra con un fundido: a mitad de camino axe mide colores intermedios
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
      await auditar(page, { contexto: "/admin/caja (abierta)" });

      await page.getByRole("button", { name: "Cerrar caja" }).click();
      const cierre = page.getByRole("dialog", { name: "Cerrar caja" });
      await cierre.getByLabel("Efectivo contado").fill("20000");
      await expect(cierre.getByTestId("cierre-diferencia")).toContainText("Faltante");
      // el diálogo entra con un fundido: a mitad de camino axe mide colores intermedios
      await page.waitForTimeout(400);
      await auditar(page, { contexto: "/admin/caja (cierre)" });
      await cierre.getByRole("button", { name: "Confirmar cierre" }).click();
      await expect(page.getByTestId("caja-cerrada")).toBeVisible();
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
      await auditar(page, { contexto: "/admin/caja (cerrada)" });

      await page.getByRole("tab", { name: "Historial" }).click();
      await expect(page.getByRole("table", { name: "Cajas cerradas" })).toBeVisible();
      // la pestaña cambia de color con una transición
      await page.waitForTimeout(400);
      await auditar(page, { contexto: "/admin/caja (historial)" });
    });
  });
}

// --- Lógica pura --------------------------------------------------------------

test.describe("lib/caja", () => {
  test("montos escritos a mano", () => {
    expect(leerMonto("")).toBe(0);
    expect(leerMonto("1.500")).toBe(1500);
    expect(leerMonto("1.500,50")).toBe(1500.5);
    expect(leerMonto("$ 10.000")).toBe(10000);
    expect(leerMonto("-10")).toBeNull();
    expect(leerMonto("abc")).toBeNull();
    expect(leerMontoObligatorio("")).toBeNull();
    expect(leerMontoObligatorio("  ")).toBeNull();
    expect(leerMontoObligatorio("0")).toBe(0);
  });

  test("diferencia del arqueo", () => {
    expect(diferenciaDe(23499.5, 23000)).toBe(-499.5);
    expect(diferenciaDe(0.3, 0.1 + 0.2)).toBe(0);
    expect(diferenciaDe(100, null)).toBeNull();
    expect(tipoDiferencia(-0.004)).toBe("coincide");
    expect(tipoDiferencia(-1)).toBe("faltante");
    expect(tipoDiferencia(1)).toBe("sobrante");
    expect(textoDiferencia(0)).toBe("Coincide");
    expect(textoDiferencia(-499.5)).toMatch(/^Faltante \$\s?499,50$/);
    expect(textoDiferencia(500)).toMatch(/^Sobrante \$\s?500$/);
  });

  test("medios con ventas", () => {
    expect(mediosConVentas(VENTAS).map((v) => v.medioPago)).toEqual(["EFECTIVO", "TARJETA_DEBITO"]);
    const sinVentas = VENTAS.map((v) => ({ ...v, cantidad: 0, total: 0 }));
    expect(mediosConVentas(sinVentas).map((v) => v.medioPago)).toEqual(["EFECTIVO"]);
  });
});
