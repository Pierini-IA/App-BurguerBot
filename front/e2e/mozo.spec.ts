import { test, expect, type Page } from "@playwright/test";
import { sesionSimulada, simularApi, responderJson, MANEJADA } from "./api-simulada";
import { auditar, ESQUEMAS, nombreEsquema } from "./axe";
import {
  agregarProducto,
  armarComanda,
  cambiarCantidad,
  leerMonto,
  mesasConNuevasListas,
  propinaDe,
  resumenSalon,
  tiempoAbierta,
  totalComanda,
  type LineaComanda,
} from "../lib/salon/comanda";
import type { ProductoMenu } from "../lib/api/menu";
import type { MesaSalon } from "../lib/api/salon";

/**
 * Pantalla del mozo (`/mozo`, ADR-019) con la API simulada (proyecto `sin-backend`), a tamaño
 * de celular: abrir una mesa, mandar una comanda, llevarla, pedir la cuenta, cobrar y mover.
 */

test.use({ viewport: { width: 390, height: 844 } });

// --- Salón simulado -------------------------------------------------------

const MENU = {
  local: { nombre: "Dio Gourmet Recoleta" },
  modalidadesPermitidas: ["RETIRAR", "DELIVERY"],
  categorias: [
    {
      id: 1,
      nombre: "Hamburguesas",
      productos: [
        {
          id: 10,
          nombre: "Bacon Premium",
          precio: 12000,
          disponible: true,
          extrasDisponibles: [{ id: 19, nombre: "Huevo de campo", precioAdicional: 1500, activo: true }],
        },
        { id: 11, nombre: "Clásica", precio: 9000, disponible: true, extrasDisponibles: [] },
        { id: 12, nombre: "Agotada", precio: 9000, disponible: true, estaAgotado: true },
      ],
    },
    { id: 2, nombre: "Bebidas", productos: [{ id: 20, nombre: "Limonada", precio: 3500, disponible: true }] },
  ],
};

interface ComandaSim {
  id: number;
  estado: string;
  estadoNombre: string;
  horaPedido: string;
  total: number;
  items: Array<{ cantidad: number; producto: string; extras: string[]; observaciones?: string; subtotal: number }>;
}
interface MesaSim {
  id: number;
  numero: number;
  capacidad: number;
  comensales: number | null;
  abiertaEn: string | null;
  cuentaPedida: boolean;
  mozo: string | null;
  comandas: ComandaSim[];
}

const NOMBRE_ESTADO: Record<string, string> = {
  PENDIENTE: "Pendiente",
  EN_PREPARACION: "En preparación",
  LISTO: "Listo",
  ENTREGADO: "Entregado",
};

function salonInicial(): MesaSim[] {
  const haceMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  return [
    { id: 1, numero: 1, capacidad: 2, comensales: null, abiertaEn: null, cuentaPedida: false, mozo: null, comandas: [] },
    {
      id: 2,
      numero: 2,
      capacidad: 4,
      comensales: 3,
      abiertaEn: haceMin(25),
      cuentaPedida: false,
      mozo: "mozo_recoleta",
      comandas: [
        {
          id: 31,
          estado: "LISTO",
          estadoNombre: "Listo",
          horaPedido: haceMin(20),
          total: 27000,
          items: [
            { cantidad: 2, producto: "Bacon Premium", extras: ["Huevo de campo"], observaciones: "sin cebolla", subtotal: 27000 },
          ],
        },
      ],
    },
    { id: 4, numero: 4, capacidad: 6, comensales: null, abiertaEn: null, cuentaPedida: false, mozo: null, comandas: [] },
  ];
}

function vista(m: MesaSim) {
  return {
    id: m.id,
    numero: m.numero,
    capacidad: m.capacidad,
    estado: !m.abiertaEn ? "LIBRE" : m.cuentaPedida ? "CUENTA_PEDIDA" : "OCUPADA",
    comensales: m.comensales,
    abiertaEn: m.abiertaEn,
    mozo: m.mozo,
    total: m.comandas.reduce((s, c) => s + c.total, 0),
    comandas: m.comandas.length,
    comandasListas: m.comandas.filter((c) => c.estado === "LISTO").length,
  };
}
const detalle = (m: MesaSim) => ({ ...vista(m), comandasDetalle: [...m.comandas].reverse() });

interface Llamada {
  path: string;
  body: Record<string, unknown> | null;
}

async function abrirSalon(page: Page, rol: "ROLE_MOZO" | "ROLE_ADMIN" = "ROLE_MOZO") {
  const mesas = salonInicial();
  const llamadas: Llamada[] = [];
  let siguienteComanda = 40;
  const productos = MENU.categorias.flatMap((c) => c.productos) as Array<{
    id: number;
    nombre: string;
    precio: number;
    extrasDisponibles?: Array<{ id: number; nombre: string; precioAdicional: number }>;
  }>;

  await sesionSimulada(page, rol);
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      if (path.startsWith("/menu/")) return MENU;
      if (!path.startsWith("/salon/mesas")) return undefined;
      if (path === "/salon/mesas") return mesas.map(vista);

      const m = path.match(/^\/salon\/mesas\/(\d+)(?:\/(.+))?$/);
      const mesa = m && mesas.find((x) => x.id === Number(m[1]));
      if (!m || !mesa) {
        void responderJson(route, { message: "La mesa no existe" }, 404);
        return MANEJADA;
      }
      const accion = m[2];
      if (metodo === "GET") return detalle(mesa);

      const body = (route.request().postDataJSON() ?? null) as Record<string, unknown> | null;
      llamadas.push({ path, body });

      if (accion === "comandas") {
        const items = (body?.items ?? []) as Array<{ productoId: number; cantidad: number; extrasIds: number[]; observaciones?: string }>;
        if (!mesa.abiertaEn) {
          mesa.abiertaEn = new Date().toISOString();
          mesa.comensales = Number(body?.comensales);
          mesa.mozo = "mozo_recoleta";
        }
        mesa.cuentaPedida = false;
        const detalleItems = items.map((it) => {
          const p = productos.find((x) => x.id === it.productoId)!;
          const extras = (p.extrasDisponibles ?? []).filter((e) => it.extrasIds.includes(e.id));
          const unitario = p.precio + extras.reduce((s, e) => s + e.precioAdicional, 0);
          return {
            cantidad: it.cantidad,
            producto: p.nombre,
            extras: extras.map((e) => e.nombre),
            observaciones: it.observaciones,
            subtotal: unitario * it.cantidad,
          };
        });
        mesa.comandas.push({
          id: siguienteComanda++,
          estado: "PENDIENTE",
          estadoNombre: NOMBRE_ESTADO.PENDIENTE,
          horaPedido: new Date().toISOString(),
          total: detalleItems.reduce((s, i) => s + i.subtotal, 0),
          items: detalleItems,
        });
        void responderJson(route, detalle(mesa), 201);
        return MANEJADA;
      }
      const entregar = accion?.match(/^comandas\/(\d+)\/entregar$/);
      if (entregar) {
        const c = mesa.comandas.find((x) => x.id === Number(entregar[1]))!;
        c.estado = "ENTREGADO";
        c.estadoNombre = NOMBRE_ESTADO.ENTREGADO;
        return detalle(mesa);
      }
      if (accion === "pedir-cuenta") {
        mesa.cuentaPedida = true;
        return detalle(mesa);
      }
      if (accion === "cobrar") {
        const cobro = {
          mesaId: mesa.id,
          numero: mesa.numero,
          total: mesa.comandas.reduce((s, c) => s + c.total, 0),
          propina: (body?.propina as number | undefined) ?? null,
          medioPago: body?.medioPago,
          comandas: mesa.comandas.length,
        };
        Object.assign(mesa, { comensales: null, abiertaEn: null, cuentaPedida: false, mozo: null, comandas: [] });
        return cobro;
      }
      if (accion === "mover") {
        const destino = mesas.find((x) => x.id === Number(body?.destinoMesaId))!;
        if (destino.abiertaEn) {
          void responderJson(route, { message: "La mesa de destino está ocupada" }, 409);
          return MANEJADA;
        }
        Object.assign(destino, {
          comensales: mesa.comensales,
          abiertaEn: mesa.abiertaEn,
          cuentaPedida: mesa.cuentaPedida,
          mozo: mesa.mozo,
          comandas: mesa.comandas,
        });
        Object.assign(mesa, { comensales: null, abiertaEn: null, cuentaPedida: false, mozo: null, comandas: [] });
        return detalle(destino);
      }
      return undefined;
    },
  });

  await page.goto("/mozo");
  await expect(page.getByRole("list", { name: "Mesas del salón" })).toBeVisible({ timeout: 30_000 });
  return { mesas, llamadas };
}

const mesa = (page: Page, numero: number) => page.getByTestId(`mesa-${numero}`);

// --- Flujo ----------------------------------------------------------------

test.describe("Mozo — salón", () => {
  test("ve las mesas con su estado, total y aviso de comanda lista", async ({ page }) => {
    await abrirSalon(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dio Gourmet Recoleta");
    await expect(page.getByTestId("resumen-salon")).toContainText("1 ocupadas");
    await expect(page.getByTestId("resumen-salon")).toContainText("2 libres");
    await expect(page.getByTestId("resumen-salon")).toContainText("1 para llevar");

    await expect(mesa(page, 1)).toHaveAttribute("data-estado", "LIBRE");
    await expect(mesa(page, 1)).toContainText("Libre");
    await expect(mesa(page, 2)).toHaveAttribute("data-estado", "OCUPADA");
    await expect(mesa(page, 2)).toContainText("Ocupada");
    await expect(mesa(page, 2)).toContainText("1 lista");
    await expect(mesa(page, 2)).toContainText(/\$\s?27\.000/);
    // el nombre accesible cuenta lo mismo que se ve
    await expect(mesa(page, 2)).toHaveAccessibleName(/Mesa 2.*1 lista para llevar.*Ocupada.*3 personas/);

    // sin scroll horizontal en el celular
    const desborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(desborda).toBe(false);
  });

  test("abre una mesa libre y manda la comanda a cocina con extras y nota", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 1).click();
    await expect(page).toHaveURL(/mesa=1&cargar=1/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mesa 1");

    // comensales: arranca en 2, se sube a 3 y no baja de 1
    await expect(page.getByTestId("comensales")).toHaveText("2");
    await page.getByRole("button", { name: "Un comensal más" }).click();
    await expect(page.getByTestId("comensales")).toHaveText("3");

    // los agotados no se ofrecen
    await expect(page.getByRole("button", { name: /^Agregar Agotada/ })).toHaveCount(0);

    await page.getByRole("button", { name: /^Agregar Bacon Premium/ }).click();
    await page.getByRole("button", { name: /^Agregar Bacon Premium/ }).click();
    await page.getByRole("button", { name: "Bebidas", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Agregar Bacon Premium/ })).toHaveCount(0);
    await page.getByRole("button", { name: /^Agregar Limonada/ }).click();
    await expect(page.getByTestId("comanda-total")).toHaveText(/\$\s?27\.500/);

    await page.getByRole("button", { name: /Revisar comanda/ }).click();
    const hoja = page.getByRole("dialog", { name: "Comanda de la mesa 1" });
    await expect(hoja).toContainText("Abre la mesa para 3");
    await expect(hoja.getByLabel("Cantidad de Bacon Premium")).toHaveText("2");

    // los extras vienen plegados (algunos productos tienen más de diez)
    await expect(hoja.getByRole("button", { name: /Huevo de campo/ })).toHaveCount(0);
    await hoja.getByRole("button", { name: /^Extras/ }).click();
    await hoja.getByRole("button", { name: /Huevo de campo/ }).click();
    await expect(hoja.getByRole("button", { name: /^Huevo de campo/ })).toHaveAttribute("aria-pressed", "true");
    await hoja.getByLabel("Nota para cocina de Bacon Premium").fill("sin cebolla");
    await hoja.getByRole("button", { name: "Sumar una unidad de Limonada" }).click();

    await hoja.getByRole("button", { name: "Enviar a cocina" }).click();
    await expect(page.getByText("Comanda de la mesa 1 enviada a cocina")).toBeVisible();

    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].path).toBe("/salon/mesas/1/comandas");
    expect(llamadas[0].body).toEqual({
      comensales: 3,
      items: [
        { productoId: 10, cantidad: 2, extrasIds: [19], observaciones: "sin cebolla" },
        { productoId: 20, cantidad: 2, extrasIds: [] },
      ],
    });

    // queda en la cuenta de la mesa, ya ocupada
    await expect(page).toHaveURL(/\/mozo\?mesa=1$/);
    await expect(page.getByTestId("estado-mesa")).toHaveText("Ocupada");
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?34\.000/);
    const comanda = page.getByTestId("comanda-40");
    await expect(comanda).toContainText("Pendiente");
    await expect(comanda).toContainText("Bacon Premium");
    await expect(comanda).toContainText("+ Huevo de campo");
    await expect(comanda.getByTestId("nota-item")).toContainText("sin cebolla");

    // atrás (flecha de la barra) vuelve a las mesas
    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(mesa(page, 1)).toHaveAttribute("data-estado", "OCUPADA");
  });

  test("lleva la comanda lista, pide la cuenta y cobra con propina: la mesa queda libre", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 2).click();
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?27\.000/);
    const comanda = page.getByTestId("comanda-31");
    await expect(comanda).toContainText("Listo");

    await comanda.getByRole("button", { name: "Ya la llevé a la mesa" }).click();
    await expect(comanda).toContainText("Entregado");
    await expect(comanda.getByRole("button", { name: "Ya la llevé a la mesa" })).toHaveCount(0);

    const acciones = page.getByRole("navigation", { name: "Acciones de la mesa" });
    await acciones.getByRole("button", { name: "Pedir cuenta" }).click();
    await expect(page.getByTestId("estado-mesa")).toHaveText("Pidió la cuenta");
    await expect(acciones.getByRole("button", { name: "Cuenta pedida" })).toBeDisabled();

    await acciones.getByRole("button", { name: "Cobrar" }).click();
    const cobro = page.getByRole("dialog", { name: "Cobrar mesa 2" });
    await expect(cobro.getByTestId("cobro-total")).toHaveText(/\$\s?27\.000/);

    // un monto mal escrito no se manda
    await cobro.getByRole("radio", { name: "Otro monto" }).click();
    await cobro.getByLabel("Propina en pesos").fill("abc");
    await cobro.getByRole("button", { name: "Cobrar y liberar la mesa" }).click();
    await expect(cobro.getByRole("alert")).toContainText("propina");
    expect(llamadas.filter((l) => l.path.endsWith("/cobrar"))).toHaveLength(0);

    await cobro.getByRole("radio", { name: /^10%/ }).click();
    await expect(cobro.getByTestId("cobro-total")).toHaveText(/\$\s?29\.700/);
    await cobro.getByRole("radio", { name: "Tarjeta de débito" }).click();
    await cobro.getByRole("button", { name: "Cobrar y liberar la mesa" }).click();

    await expect(page.getByText(/Mesa 2 cobrada · \$\s?29\.700/)).toBeVisible();
    expect(llamadas.map((l) => l.path)).toEqual([
      "/salon/mesas/2/comandas/31/entregar",
      "/salon/mesas/2/pedir-cuenta",
      "/salon/mesas/2/cobrar",
    ]);
    expect(llamadas[2].body).toEqual({ medioPago: "TARJETA_DEBITO", propina: 2700 });

    await expect(page).toHaveURL(/\/mozo$/);
    await expect(mesa(page, 2)).toHaveAttribute("data-estado", "LIBRE");
  });

  test("cambia la cuenta a otra mesa libre", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 2).click();
    await page.getByRole("button", { name: "Cambiar de mesa" }).click();
    const dialogo = page.getByRole("dialog", { name: "Cambiar la mesa 2" });
    await expect(dialogo.getByRole("list", { name: "Mesas libres" }).getByRole("button")).toHaveCount(2);
    await dialogo.getByRole("button", { name: /Pasar a la mesa 4/ }).click();

    await expect(page.getByText("La cuenta pasó a la mesa 4")).toBeVisible();
    expect(llamadas).toEqual([{ path: "/salon/mesas/2/mover", body: { destinoMesaId: 4 } }]);
    await expect(page).toHaveURL(/mesa=4$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mesa 4");
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?27\.000/);
  });

  test("agregar a una mesa ocupada no vuelve a pedir comensales", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 2).click();
    await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("link", { name: "Agregar" }).click();
    await expect(page).toHaveURL(/mesa=2&cargar=1/);
    await expect(page.getByTestId("comensales")).toHaveCount(0);

    await page.getByLabel("Buscar producto").fill("limo");
    await expect(page.getByRole("button", { name: /^Agregar / })).toHaveCount(1);
    await page.getByRole("button", { name: /^Agregar Limonada/ }).click();
    await page.getByRole("button", { name: /Revisar comanda/ }).click();
    await page.getByRole("button", { name: "Enviar a cocina" }).click();

    await expect(page.getByTestId("comanda-40")).toBeVisible();
    expect(llamadas[0].body).toEqual({ items: [{ productoId: 20, cantidad: 1, extrasIds: [] }] });
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?30\.500/);
  });

  test("el admin entra al salón y tiene cómo volver al panel", async ({ page }) => {
    await abrirSalon(page, "ROLE_ADMIN");
    await expect(page.getByRole("link", { name: "Volver al panel" })).toHaveAttribute("href", "/admin/mesas");
  });
});

for (const esquema of ESQUEMAS) {
  test.describe(`Mozo — accesibilidad AA, modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema });

    test("mesas, cuenta, carga, revisión y cobro", async ({ page }) => {
      await abrirSalon(page);
      await auditar(page, { contexto: "/mozo (mesas)" });

      await mesa(page, 2).click();
      await expect(page.getByTestId("comanda-31")).toBeVisible();
      await auditar(page, { contexto: "/mozo (cuenta de la mesa)" });

      await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("button", { name: "Cobrar" }).click();
      await expect(page.getByRole("dialog", { name: "Cobrar mesa 2" })).toBeVisible();
      await auditar(page, { contexto: "/mozo (cobro)" });
      await page.keyboard.press("Escape");

      await page.goto("/mozo?mesa=1&cargar=1");
      await page.getByRole("button", { name: /^Agregar Bacon Premium/ }).click();
      await auditar(page, { contexto: "/mozo (carga)" });

      await page.getByRole("button", { name: /Revisar comanda/ }).click();
      await expect(page.getByRole("dialog", { name: "Comanda de la mesa 1" })).toBeVisible();
      // la hoja entra con un fundido: a mitad de camino axe mide colores intermedios
      await page.waitForTimeout(500);
      await page.getByRole("button", { name: /^Extras/ }).click();
      await auditar(page, { contexto: "/mozo (revisión)" });
    });
  });
}

// --- Lógica pura ----------------------------------------------------------

test.describe("lib/salon/comanda", () => {
  const bacon = MENU.categorias[0].productos[0] as unknown as ProductoMenu;
  const limonada = MENU.categorias[1].productos[0] as unknown as ProductoMenu;

  test("agregar suma a la línea igual, salvo que esté personalizada", () => {
    let lineas: LineaComanda[] = [];
    lineas = agregarProducto(lineas, bacon, "a");
    lineas = agregarProducto(lineas, bacon, "b");
    expect(lineas).toHaveLength(1);
    expect(lineas[0].cantidad).toBe(2);

    // con nota, el siguiente va en una línea aparte
    lineas = lineas.map((l) => ({ ...l, nota: "sin cebolla" }));
    lineas = agregarProducto(lineas, bacon, "c");
    expect(lineas.map((l) => l.cantidad)).toEqual([2, 1]);

    expect(cambiarCantidad(lineas, "c", -1)).toHaveLength(1);
  });

  test("total y cuerpo de la comanda", () => {
    const lineas: LineaComanda[] = [
      { clave: "a", producto: bacon, cantidad: 2, extrasIds: [19, 999], nota: "  sin cebolla " },
      { clave: "b", producto: limonada, cantidad: 1, extrasIds: [], nota: "" },
    ];
    expect(totalComanda(lineas)).toBe(2 * (12000 + 1500) + 3500);
    expect(armarComanda(lineas, 4)).toEqual({
      comensales: 4,
      items: [
        { productoId: 10, cantidad: 2, extrasIds: [19], observaciones: "sin cebolla" },
        { productoId: 20, cantidad: 1, extrasIds: [] },
      ],
    });
    expect(armarComanda(lineas)).not.toHaveProperty("comensales");
  });

  test("propina y montos a mano", () => {
    expect(propinaDe(27000, 10)).toBe(2700);
    expect(propinaDe(27050, 15)).toBe(4058);
    expect(leerMonto("")).toBe(0);
    expect(leerMonto("1.500")).toBe(1500);
    expect(leerMonto("$ 1.500,50")).toBe(1500.5);
    expect(leerMonto("-10")).toBeNull();
    expect(leerMonto("abc")).toBeNull();
  });

  test("tiempo de la mesa, resumen y aviso de comandas listas", () => {
    const ahora = Date.parse("2026-12-02T22:00:00Z");
    expect(tiempoAbierta(null, ahora)).toBeNull();
    expect(tiempoAbierta("2026-12-02T21:35:00Z", ahora)).toBe("25 min");
    expect(tiempoAbierta("2026-12-02T20:50:00Z", ahora)).toBe("1 h 10");
    expect(tiempoAbierta("2026-12-02T20:00:00Z", ahora)).toBe("2 h");

    const base = { capacidad: 4, comensales: null, abiertaEn: null, mozo: null, total: 0, comandas: 0 };
    const antes: MesaSalon[] = [
      { ...base, id: 1, numero: 1, estado: "LIBRE", comandasListas: 0 },
      { ...base, id: 2, numero: 2, estado: "OCUPADA", comandasListas: 0 },
      { ...base, id: 3, numero: 3, estado: "CUENTA_PEDIDA", comandasListas: 1 },
    ];
    expect(resumenSalon(antes)).toEqual({ libres: 1, ocupadas: 1, cuenta: 1, listas: 1 });
    const despues = antes.map((m) => (m.id === 2 ? { ...m, comandasListas: 1 } : m));
    expect(mesasConNuevasListas(antes, despues).map((m) => m.numero)).toEqual([2]);
  });
});
