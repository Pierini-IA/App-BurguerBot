import { test, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fakeJwt } from "./jwt";

/**
 * Dashboard y Pedidos (ADMIN) con la API simulada: no necesitan el backend.
 * Cubren KPIs, skeleton/vacío, tabla (orden, filtros, búsqueda, paginación), detalle con
 * extras, cambio de estado (OK, 409 y 403), cancelar con confirmación y axe en claro y oscuro.
 * El recorrido contra el backend real está en `dashboard.spec.ts` y `admin-pedidos.spec.ts`.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const TEL = "+5491198765432";

type Estado = "PENDIENTE" | "CONFIRMADO" | "EN_PREPARACION" | "LISTO" | "EN_CAMINO" | "ENTREGADO" | "CANCELADO";

function hoyA(h: number, m: number) {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

function pedido(id: number, estado: Estado, extra: Record<string, unknown> = {}) {
  return {
    id,
    estado,
    modalidad: "RETIRAR",
    origenPedido: "LOCAL",
    horaPedido: hoyA(12, id % 60),
    medioPago: "EFECTIVO",
    total: 1000 * id,
    cliente: { id, nombre: `Cliente ${id}`, telefono: `+54911000${id}` },
    items: [{ id: id * 10, cantidad: 1, producto: { id: 1, nombre: "Hamburguesa", precio: 1000 * id }, extrasSeleccionados: [] }],
    ...extra,
  };
}

/** 23 pedidos: alcanza para paginar (10 por página) y tiene de todos los estados. */
function pedidosBase() {
  const estados: Estado[] = ["PENDIENTE", "EN_PREPARACION", "LISTO", "ENTREGADO", "CANCELADO"];
  const lista = Array.from({ length: 22 }, (_, i) => pedido(i + 1, estados[i % estados.length]));
  lista.push(
    pedido(500, "PENDIENTE", {
      modalidad: "DELIVERY",
      origenPedido: "BOT",
      direccionEnvio: "Av. Siempreviva 742",
      cliente: { id: 500, nombre: "Lisa Simpson", telefono: "+5491155550000" },
      total: 9300,
      items: [
        {
          id: 5001,
          cantidad: 2,
          producto: { id: 7, nombre: "Doble cheddar", precio: 4000 },
          subtotal: 9300,
          extrasSeleccionados: [
            { extra: { id: 1, nombre: "Panceta", precioAdicional: 450 } },
            { extra: { id: 2, nombre: "Huevo", precioAdicional: 200 } },
          ],
        },
      ],
    })
  );
  return lista;
}

interface Escenario {
  pedidos: ReturnType<typeof pedidosBase>;
  stats?: Record<string, number>;
  /** Respuesta forzada para el próximo PATCH de estado. */
  errorEstado?: { status: number; message: string };
  demoraStats?: number;
}

async function prepararSesion(page: Page) {
  const token = fakeJwt("ROLE_ADMIN");
  await page.context().addCookies([{ name: "platto_session", value: token, url: test.info().project.use.baseURL ?? "http://localhost:3000" }]);
  await page.addInitScript(
    ({ token, tel }) => {
      localStorage.setItem("dio_burger_token", token);
      localStorage.setItem(
        "auth-storage",
        JSON.stringify({
          state: { token, user: { username: "admin_e2e", rol: "ADMIN", telefonoLocal: tel }, isAuthenticated: true },
          version: 0,
        })
      );
    },
    { token, tel: TEL }
  );
}

async function mockApi(page: Page, esc: Escenario) {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

  await page.route(/localhost:8080\/(api|ws)/, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const metodo = route.request().method();
    if (metodo === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

    if (path === "/local/mi-local") {
      return json(route, {
        localId: 1,
        nombre: "Platto Test",
        direccion: "Calle 1",
        telefono: TEL,
        planSuscripcion: "PREMIUM",
        planNombre: "Premium",
        planActivo: true,
        features: ["SISTEMA_RESERVAS", "REPORTES_AVANZADOS", "BOT_WHATSAPP"],
      });
    }
    if (path === "/local/estadisticas/dia") {
      if (esc.demoraStats) await new Promise((r) => setTimeout(r, esc.demoraStats));
      return json(
        route,
        esc.stats ?? { totalPedidos: 23, totalReservas: 3, ingresosPedidos: 50000, ingresosReservas: 12000, ingresosTotal: 62000 }
      );
    }
    if (path === "/local/pedidos" || path === "/local/pedidos/rango") return json(route, esc.pedidos);
    const porId = path.match(/^\/local\/pedidos\/(\d+)$/);
    if (porId) return json(route, esc.pedidos.find((p) => p.id === Number(porId[1])) ?? {}, 200);
    if (path === "/admin/ingredientes") {
      return json(route, [
        { id: 1, nombre: "Pan", stockActual: 0, unidadMedida: "UNIDAD" },
        { id: 2, nombre: "Cheddar", stockActual: 12, unidadMedida: "FETA" },
      ]);
    }
    const estado = path.match(/^\/cocina\/pedidos\/(\d+)\/estado$/);
    if (estado && metodo === "PATCH") {
      if (esc.errorEstado) {
        const { status, message } = esc.errorEstado;
        esc.errorEstado = undefined;
        return json(route, { status, message }, status);
      }
      const p = esc.pedidos.find((x) => x.id === Number(estado[1]))!;
      p.estado = url.searchParams.get("nuevoEstado") as Estado;
      return json(route, p);
    }
    // WebSocket (SockJS) y cualquier otra cosa: sin datos.
    if (path.startsWith("/ws")) return route.abort();
    return json(route, []);
  });
}

async function auditar(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  const resumen = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`
  );
  expect(resumen, `violaciones de axe:\n${resumen.join("\n")}`).toEqual([]);
}

test.describe("Admin — Dashboard (API simulada)", () => {
  test("KPIs con la tarjeta dorada de ingresos y ticket promedio", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, { pedidos: pedidosBase(), demoraStats: 600 });
    await page.goto("/admin/dashboard");

    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible({ timeout: 20_000 });
    const ingresos = page.getByTestId("kpi-ingresos");
    // mientras carga hay skeleton
    await expect(ingresos.getByText("Cargando…")).toBeAttached();
    await expect(ingresos).toContainText("$ 62.000", { timeout: 10_000 });
    await expect(ingresos).toHaveClass(/bg-primary/);
    await expect(page.getByTestId("kpi-pedidos")).toContainText("23");
    await expect(page.getByTestId("kpi-reservas")).toContainText("3");
    // ingresos de pedidos / pedidos con ingreso (no PENDIENTE ni CANCELADO): 50000 / 13
    await expect(page.getByTestId("kpi-ticket")).toContainText("$ 3.846");
    await expect(page.getByTestId("kpi-ticket")).toContainText("13 pedidos con ingreso");

    await expect(page.getByRole("region", { name: "Últimos pedidos" })).toContainText("#500");
    await expect(page.getByRole("region", { name: "Stock bajo" })).toContainText("Pan");
  });

  test("estado vacío cuando no hay movimiento", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, {
      pedidos: [],
      stats: { totalPedidos: 0, totalReservas: 0, ingresosPedidos: 0, ingresosReservas: 0, ingresosTotal: 0 },
    });
    await page.goto("/admin/dashboard");
    await expect(page.getByTestId("dashboard-vacio")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("kpi-ticket")).toContainText("—");
  });
});

test.describe("Admin — Pedidos (API simulada)", () => {
  test("tabla: orden, filtros, búsqueda y paginación", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, { pedidos: pedidosBase() });
    await page.goto("/admin/pedidos");

    const tabla = page.getByRole("table", { name: "Pedidos" });
    await expect(tabla).toBeVisible({ timeout: 20_000 });
    const paginacion = page.getByRole("navigation", { name: "Paginación de pedidos" });
    await expect(paginacion).toContainText("23 pedidos · Página 1 de 3");
    await expect(tabla.locator("tbody tr")).toHaveCount(10);

    await page.getByRole("button", { name: "Página siguiente" }).click();
    await expect(paginacion).toContainText("Página 2 de 3");
    await page.getByRole("button", { name: "Página anterior" }).click();

    // orden por total: ascendente pone primero el #1 ($1.000)
    await page.getByRole("button", { name: "Total" }).click();
    await expect(tabla.locator("tbody tr").first()).toContainText("#1");
    await expect(tabla.getByRole("columnheader", { name: "Total" })).toHaveAttribute("aria-sort", "ascending");

    // filtro por estado
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /Cancelados/ }).click();
    await expect(paginacion).toContainText("4 pedidos");
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /Todos/ }).click();

    // filtro por modalidad
    await page.getByRole("button", { name: "Delivery", exact: true }).click();
    await expect(tabla.locator("tbody tr")).toHaveCount(1);
    await expect(tabla).toContainText("Lisa Simpson");
    await page.getByRole("button", { name: "Todas", exact: true }).click();

    // búsqueda por cliente y sin resultados
    const buscar = page.getByRole("searchbox", { name: /buscar/i });
    await buscar.fill("lisa");
    await expect(tabla.locator("tbody tr")).toHaveCount(1);
    await buscar.fill("zzz-no-existe");
    await expect(page.getByText("Ningún pedido coincide con los filtros")).toBeVisible();
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(paginacion).toContainText("23 pedidos");
  });

  test("detalle con extras y precio, avance de estado y cancelación confirmada", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, { pedidos: pedidosBase() });
    await page.goto("/admin/pedidos");

    await page.getByRole("button", { name: "Ver detalle del pedido #500", exact: true }).click();
    const detalle = page.getByRole("dialog", { name: "Pedido #500" });
    await expect(detalle).toBeVisible();
    await expect(detalle).toContainText("Doble cheddar");
    await expect(detalle).toContainText("+ Panceta");
    await expect(detalle).toContainText("+$ 450 c/u");
    await expect(detalle.getByTestId("detalle-total")).toHaveText("$ 9.300");

    await detalle.getByRole("button", { name: "Empezar preparación" }).click();
    await expect(page.getByText("Pedido #500: En preparación")).toBeVisible();
    await expect(detalle.getByRole("button", { name: "Marcar listo" })).toBeVisible();

    // cancelar pide confirmación; "Volver" no cancela
    await detalle.getByRole("button", { name: "Cancelar pedido" }).click();
    const confirmar = page.getByRole("alertdialog", { name: "¿Cancelar el pedido #500?" });
    await expect(confirmar).toBeVisible();
    await confirmar.getByRole("button", { name: "Volver" }).click();
    await expect(confirmar).toBeHidden();
    await expect(detalle.getByRole("button", { name: "Marcar listo" })).toBeVisible();

    await detalle.getByRole("button", { name: "Cancelar pedido" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, cancelar pedido" }).click();
    await expect(page.getByText("Pedido #500: Cancelado")).toBeVisible();
    await expect(detalle).toContainText("no admite más cambios");
  });

  test("transición rechazada por el backend: toast claro con 409 y 403", async ({ page }) => {
    await prepararSesion(page);
    const esc: Escenario = {
      pedidos: pedidosBase(),
      errorEstado: { status: 409, message: "Transición inválida: ENTREGADO → EN_PREPARACION" },
    };
    await mockApi(page, esc);
    await page.goto("/admin/pedidos");

    await page.getByRole("button", { name: "Ver detalle del pedido #1", exact: true }).click();
    const detalle = page.getByRole("dialog", { name: "Pedido #1" });
    await detalle.getByRole("button", { name: "Empezar preparación" }).click();
    await expect(page.getByText(/No se puede hacer ese cambio de estado: Transición inválida/)).toBeVisible();

    esc.errorEstado = { status: 403, message: "Solo ADMIN o COCINA pueden hacer esto" };
    await detalle.getByRole("button", { name: "Empezar preparación" }).click();
    await expect(page.getByText(/Tu usuario no tiene permiso para ese cambio: Solo ADMIN/)).toBeVisible();
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accesibilidad AA admin — modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test("dashboard", async ({ page }) => {
      await prepararSesion(page);
      await mockApi(page, { pedidos: pedidosBase() });
      await page.goto("/admin/dashboard");
      await expect(page.getByTestId("kpi-ingresos")).toContainText("$ 62.000", { timeout: 20_000 });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });

    test("pedidos y detalle", async ({ page }) => {
      await prepararSesion(page);
      await mockApi(page, { pedidos: pedidosBase() });
      await page.goto("/admin/pedidos");
      await expect(page.getByRole("table", { name: "Pedidos" })).toBeVisible({ timeout: 20_000 });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);

      await page.getByRole("button", { name: "Ver detalle del pedido #500", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Pedido #500" })).toBeVisible();
      await page.waitForTimeout(400); // animación de entrada del sheet
      await auditar(page);

      await page.getByRole("button", { name: "Cancelar pedido" }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await page.waitForTimeout(300);
      await auditar(page);
    });
  });
}
