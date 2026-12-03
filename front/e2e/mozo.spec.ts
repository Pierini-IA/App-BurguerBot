import { test, expect, type Page } from "@playwright/test";
import { sesionSimulada, simularApi, responderJson, MANEJADA, TEL_DEMO } from "./api-simulada";
import { auditar, ESQUEMAS, nombreEsquema } from "./axe";
import { fakeJwt } from "./jwt";
import { agregarDigito, borrarDigito, debeEnviarse, pinValido } from "../lib/auth/pin";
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
import { PARTES_MAX, PARTES_MIN, diferencia, dividirEnPartes, divisionCompleta, montoEditable } from "../lib/salon/division";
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

/** Mesa 3 abierta con una comanda que la cocina todavía no empezó: para unir y anular (ADR-023). */
function mesa3Pendiente(): MesaSim {
  const haceMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  return {
    id: 3,
    numero: 3,
    capacidad: 2,
    comensales: 2,
    abiertaEn: haceMin(10),
    cuentaPedida: false,
    mozo: "mozo_recoleta",
    comandas: [
      {
        id: 32,
        estado: "PENDIENTE",
        estadoNombre: "Pendiente",
        horaPedido: haceMin(5),
        total: 9000,
        items: [{ cantidad: 1, producto: "Clásica", extras: [], subtotal: 9000 }],
      },
    ],
  };
}

const libre = () => ({ comensales: null, abiertaEn: null, cuentaPedida: false, mozo: null, comandas: [] as ComandaSim[] });

async function abrirSalon(page: Page, rol: "ROLE_MOZO" | "ROLE_ADMIN" = "ROLE_MOZO", extra: MesaSim[] = []) {
  const mesas = [...salonInicial(), ...extra].sort((a, b) => a.numero - b.numero);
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
      const cancelar = accion?.match(/^comandas\/(\d+)\/cancelar$/);
      if (cancelar) {
        const c = mesa.comandas.find((x) => x.id === Number(cancelar[1]));
        if (!c || c.estado !== "PENDIENTE") {
          void responderJson(route, { message: "La cocina ya empezó esta comanda: ya no se puede anular" }, 409);
          return MANEJADA;
        }
        mesa.comandas = mesa.comandas.filter((x) => x !== c);
        if (mesa.comandas.length === 0) Object.assign(mesa, libre());
        return detalle(mesa);
      }
      if (accion === "unir") {
        const origen = mesas.find((x) => x.id === Number(body?.origenMesaId));
        if (!origen || !origen.abiertaEn || origen === mesa) {
          void responderJson(route, { message: "Las dos mesas tienen que estar abiertas" }, 409);
          return MANEJADA;
        }
        mesa.comensales = (mesa.comensales ?? 0) + (origen.comensales ?? 0);
        mesa.cuentaPedida = false;
        mesa.comandas = [...mesa.comandas, ...origen.comandas].sort((a, b) => a.id - b.id);
        Object.assign(origen, libre());
        return detalle(mesa);
      }
      if (accion === "cobrar") {
        const total = mesa.comandas.reduce((s, c) => s + c.total, 0);
        // Como el backend (ADR-023): con `pagos`, la suma tiene que dar el total de la cuenta.
        const pagos = body?.pagos as Array<{ medioPago: string; monto: number }> | undefined;
        if (pagos && pagos.reduce((s, p) => s + p.monto, 0) !== total) {
          void responderJson(route, { message: "Los pagos no suman el total de la cuenta" }, 400);
          return MANEJADA;
        }
        const principal = pagos ? pagos.reduce((m, p) => (p.monto > m.monto ? p : m), pagos[0]) : null;
        const cobro = {
          mesaId: mesa.id,
          numero: mesa.numero,
          total,
          propina: (body?.propina as number | undefined) ?? null,
          medioPago: principal ? principal.medioPago : body?.medioPago,
          comandas: mesa.comandas.length,
          pagos: pagos ?? [{ medioPago: body?.medioPago, monto: total }],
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
      requestId: expect.any(String),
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
    await page.getByRole("button", { name: "Cambiar o unir mesa" }).click();
    const dialogo = page.getByRole("dialog", { name: "Cambiar o unir la mesa 2" });
    await expect(dialogo.getByRole("list", { name: "Mesas libres" }).getByRole("button")).toHaveCount(2);
    await expect(dialogo).toContainText("No hay otras mesas abiertas para unir.");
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
    expect(llamadas[0].body).toEqual({
      requestId: expect.any(String),
      items: [{ productoId: 20, cantidad: 1, extrasIds: [] }],
    });
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?30\.500/);
  });

  test("divide la cuenta en partes iguales, cada una con su medio de pago", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 2).click();
    await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("button", { name: "Cobrar" }).click();
    const cobro = page.getByRole("dialog", { name: "Cobrar mesa 2" });
    await cobro.getByRole("button", { name: "Dividir la cuenta" }).click();

    await expect(cobro.getByRole("radio", { name: "En partes iguales" })).toHaveAttribute("aria-checked", "true");
    await expect(cobro.getByTestId("cobro-partes")).toHaveText("2");
    await expect(cobro.getByRole("button", { name: "Una parte menos" })).toBeDisabled();
    await cobro.getByRole("button", { name: "Una parte más" }).click();
    await expect(cobro.getByTestId("cobro-partes")).toHaveText("3");
    for (const n of [1, 2, 3]) await expect(cobro.getByTestId(`parte-${n}`)).toContainText(/\$\s?9\.000/);
    await expect(cobro.getByTestId("cobro-falta")).toContainText("la cuenta está completa");

    await cobro.getByLabel("Parte 2: medio de pago").selectOption("TRANSFERENCIA");
    await cobro.getByRole("button", { name: "Cobrar en 3 pagos" }).click();

    await expect(page.getByText(/Mesa 2 cobrada · \$\s?27\.000/)).toBeVisible();
    expect(llamadas.at(-1)).toEqual({
      path: "/salon/mesas/2/cobrar",
      body: {
        pagos: [
          { medioPago: "EFECTIVO", monto: 9000 },
          { medioPago: "TRANSFERENCIA", monto: 9000 },
          { medioPago: "EFECTIVO", monto: 9000 },
        ],
      },
    });
    await expect(mesa(page, 2)).toHaveAttribute("data-estado", "LIBRE");
  });

  test("con montos distintos no deja cobrar hasta que las partes sumen el total", async ({ page }) => {
    const { llamadas } = await abrirSalon(page);

    await mesa(page, 2).click();
    await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("button", { name: "Cobrar" }).click();
    const cobro = page.getByRole("dialog", { name: "Cobrar mesa 2" });
    await cobro.getByRole("button", { name: "Dividir la cuenta" }).click();
    await cobro.getByRole("radio", { name: "Montos distintos" }).click();
    const confirmar = cobro.getByRole("button", { name: /^Cobrar en \d+ pagos$/ });

    // de 13.500 + 13.500 a 20.000 + 13.500: sobra
    await cobro.getByLabel("Parte 1: monto").fill("20000");
    await expect(cobro.getByTestId("cobro-falta")).toHaveText(/Sobra \$\s?6\.500/);
    await expect(confirmar).toBeDisabled();

    // 20.000 + 5.000: falta
    await cobro.getByLabel("Parte 2: monto").fill("5000");
    await expect(cobro.getByTestId("cobro-falta")).toHaveText(/Falta asignar \$\s?2\.000/);
    await expect(confirmar).toBeDisabled();

    // una parte nueva arranca con lo que falta
    await cobro.getByRole("button", { name: "Agregar una parte" }).click();
    await expect(cobro.getByLabel("Parte 3: monto")).toHaveValue("2000");
    await expect(cobro.getByTestId("cobro-falta")).toContainText("la cuenta está completa");
    await cobro.getByLabel("Parte 2: medio de pago").selectOption("TARJETA_CREDITO");
    await cobro.getByRole("radio", { name: /^10%/ }).click();
    expect(llamadas.filter((l) => l.path.endsWith("/cobrar"))).toHaveLength(0);

    await cobro.getByRole("button", { name: "Cobrar en 3 pagos" }).click();
    await expect(page.getByText(/Mesa 2 cobrada · \$\s?29\.700/)).toBeVisible();
    expect(llamadas.at(-1)?.body).toEqual({
      pagos: [
        { medioPago: "EFECTIVO", monto: 20000 },
        { medioPago: "TARJETA_CREDITO", monto: 5000 },
        { medioPago: "EFECTIVO", monto: 2000 },
      ],
      propina: 2700,
    });
  });

  test("une otra mesa abierta a esta, con el total resultante antes de confirmar", async ({ page }) => {
    const { llamadas } = await abrirSalon(page, "ROLE_MOZO", [mesa3Pendiente()]);

    await mesa(page, 2).click();
    await page.getByRole("button", { name: "Cambiar o unir mesa" }).click();
    const dialogo = page.getByRole("dialog", { name: "Cambiar o unir la mesa 2" });
    const abiertas = dialogo.getByRole("list", { name: "Mesas abiertas" });
    await expect(abiertas.getByRole("button")).toHaveCount(1);
    await abiertas.getByRole("button", { name: /Unir con la mesa 3/ }).click();

    const confirmacion = page.getByRole("dialog", { name: "¿Unir la mesa 3 a la 2?" });
    await expect(confirmacion.getByTestId("unir-total")).toHaveText(/\$\s?36\.000/);
    expect(llamadas).toHaveLength(0);
    await confirmacion.getByRole("button", { name: "Unir mesas" }).click();

    await expect(page.getByText("La mesa 3 se unió a la mesa 2")).toBeVisible();
    expect(llamadas).toEqual([{ path: "/salon/mesas/2/unir", body: { origenMesaId: 3 } }]);
    await expect(page.getByTestId("total-mesa")).toHaveText(/\$\s?36\.000/);
    await expect(page.getByTestId("comanda-32")).toBeVisible();

    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(mesa(page, 3)).toHaveAttribute("data-estado", "LIBRE");
  });

  test("anula una comanda que la cocina no empezó; si era la única, la mesa queda libre", async ({ page }) => {
    const { llamadas } = await abrirSalon(page, "ROLE_MOZO", [mesa3Pendiente()]);

    // una comanda lista ya no se puede anular
    await mesa(page, 2).click();
    await expect(page.getByTestId("comanda-31")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Anular la comanda/ })).toHaveCount(0);
    await page.getByRole("link", { name: "Volver a las mesas" }).click();

    await mesa(page, 3).click();
    await page.getByTestId("comanda-32").getByRole("button", { name: "Anular la comanda #32" }).click();
    const confirmacion = page.getByRole("alertdialog", { name: "¿Anular la comanda #32?" });
    await confirmacion.getByRole("button", { name: "Volver" }).click();
    expect(llamadas).toHaveLength(0);

    await page.getByRole("button", { name: "Anular la comanda #32" }).click();
    await confirmacion.getByRole("button", { name: "Anular comanda" }).click();
    await expect(page.getByText("Comanda #32 anulada")).toBeVisible();
    expect(llamadas).toEqual([{ path: "/salon/mesas/3/comandas/32/cancelar", body: null }]);
    await expect(page).toHaveURL(/\/mozo$/);
    await expect(mesa(page, 3)).toHaveAttribute("data-estado", "LIBRE");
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

    test("cuenta dividida, cambiar o unir y anular", async ({ page }) => {
      await abrirSalon(page, "ROLE_MOZO", [mesa3Pendiente()]);
      await mesa(page, 2).click();

      await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("button", { name: "Cobrar" }).click();
      const cobro = page.getByRole("dialog", { name: "Cobrar mesa 2" });
      await cobro.getByRole("button", { name: "Dividir la cuenta" }).click();
      await auditar(page, { contexto: "/mozo (cobro en partes iguales)" });
      await cobro.getByRole("radio", { name: "Montos distintos" }).click();
      await cobro.getByLabel("Parte 1: monto").fill("20000");
      await expect(cobro.getByTestId("cobro-falta")).toContainText("Sobra");
      await auditar(page, { contexto: "/mozo (cobro con montos distintos)" });
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Cambiar o unir mesa" }).click();
      const dialogo = page.getByRole("dialog", { name: "Cambiar o unir la mesa 2" });
      await expect(dialogo).toBeVisible();
      await page.waitForTimeout(300);
      await auditar(page, { contexto: "/mozo (cambiar o unir)" });
      await dialogo.getByRole("button", { name: /Unir con la mesa 3/ }).click();
      await expect(page.getByTestId("unir-total")).toBeVisible();
      await auditar(page, { contexto: "/mozo (confirmar unión)" });
      await page.keyboard.press("Escape");

      await page.goto("/mozo?mesa=3");
      await page.getByRole("button", { name: "Anular la comanda #32" }).click();
      await expect(page.getByRole("alertdialog", { name: "¿Anular la comanda #32?" })).toBeVisible();
      await page.waitForTimeout(300);
      await auditar(page, { contexto: "/mozo (anular comanda)" });
    });
  });
}

// --- PIN, personal y propinas (ADR-023) -----------------------------------

const PIN_BUENO = "2468";
const MENSAJE_BLOQUEO =
  "Demasiados intentos con PIN en este dispositivo. Esperá 10 minutos o entrá con usuario y contraseña.";
/** Token de dispositivo que el backend simulado devuelve al entrar (el real lo firma por local). */
const TOKEN_DISPOSITIVO_NUEVO = "nuevo-token-del-dispositivo";

/**
 * `/login/pin` con el backend simulado: 5 fallos seguidos bloquean este dispositivo (429), como el
 * real. `token` simula un dispositivo vinculado que ya tiene su token; sin él, uno vinculado antes
 * de que existiera (el backend cuenta sus intentos por IP).
 */
async function abrirPin(
  page: Page,
  { vinculado = true, token }: { vinculado?: boolean; token?: string } = {}
) {
  const intentos: Array<{ telefonoLocal: string; pin: string; dispositivo?: string }> = [];
  let fallos = 0;
  if (vinculado) {
    await page.addInitScript(
      (valor) => localStorage.setItem("platto_local_dispositivo", valor),
      JSON.stringify({ telefonoLocal: TEL_DEMO, nombreLocal: "Dio Gourmet Recoleta", ...(token ? { token } : {}) })
    );
  }
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      if (path.startsWith("/menu/")) return MENU;
      if (path === "/salon/mesas") return salonInicial().map(vista);
      if (path !== "/auth/pin" || metodo !== "POST") return undefined;
      const body = route.request().postDataJSON() as { telefonoLocal: string; pin: string; dispositivo?: string };
      intentos.push(body);
      if (fallos >= 5) {
        void responderJson(route, { message: MENSAJE_BLOQUEO }, 429);
      } else if (body.pin !== PIN_BUENO) {
        fallos += 1;
        void responderJson(route, { message: fallos >= 5 ? MENSAJE_BLOQUEO : "PIN incorrecto" }, fallos >= 5 ? 429 : 401);
      } else {
        void responderJson(route, {
          token: fakeJwt("ROLE_MOZO"),
          type: "Bearer",
          username: "mozo_recoleta",
          rol: "ROLE_MOZO",
          telefonoLocal: TEL_DEMO,
          nombreLocal: "Dio Gourmet Recoleta",
          dispositivo: TOKEN_DISPOSITIVO_NUEVO,
        });
      }
      return MANEJADA;
    },
  });
  await page.goto("/login/pin");
  return { intentos };
}

async function marcarPin(page: Page, pin: string) {
  const teclado = page.getByRole("group", { name: "Teclado del PIN" });
  for (const d of pin) await teclado.getByRole("button", { name: d, exact: true }).click();
}

test.describe("Ingreso con PIN", () => {
  test("el login ofrece entrar con PIN", async ({ page }) => {
    await simularApi(page);
    await page.goto("/login");
    await expect(page.getByRole("link", { name: "Entrar con PIN" })).toHaveAttribute("href", "/login/pin");
  });

  test("un dispositivo sin vincular manda al login con usuario y contraseña", async ({ page }) => {
    await abrirPin(page, { vinculado: false });
    await expect(page.getByRole("heading", { name: "Este dispositivo no está vinculado" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Entrar con usuario y contraseña" })).toHaveAttribute("href", "/login");
    await expect(page.getByRole("group", { name: "Teclado del PIN" })).toHaveCount(0);
  });

  test("PIN incorrecto avisa y, al quinto, bloquea este dispositivo", async ({ page }) => {
    const { intentos } = await abrirPin(page);
    await expect(page.getByTestId("pin-local")).toHaveText("Local: Dio Gourmet Recoleta");
    const entrar = page.getByRole("button", { name: "Entrar", exact: true });
    const puntos = page.getByTestId("pin-puntos");

    // con 4 números se confirma con "Entrar"; borrar saca el último
    await marcarPin(page, "13");
    await expect(puntos).toHaveAttribute("data-largo", "2");
    await expect(entrar).toBeDisabled();
    await page.getByRole("button", { name: "Borrar el último número" }).click();
    await expect(puntos).toHaveAttribute("data-largo", "1");
    await marcarPin(page, "579");
    await entrar.click();
    // por atributo: el anunciador de rutas de Next también es un role="alert"
    const aviso = page.locator('[role="alert"][data-tipo]');
    await expect(aviso).toHaveText("PIN incorrecto. Probá de nuevo.");
    await expect(aviso).toHaveAttribute("data-tipo", "pin");
    await expect(puntos).toHaveAttribute("data-largo", "0");
    // vinculado sin token (de antes): no manda el campo `dispositivo`
    expect(intentos[0]).toEqual({ telefonoLocal: TEL_DEMO, pin: "1579" });

    // con 6 se manda solo
    await marcarPin(page, "111111");
    await expect.poll(() => intentos.length).toBe(2);
    await expect(aviso).toHaveAttribute("data-tipo", "pin");

    for (const pin of ["2222", "3333"]) {
      await marcarPin(page, pin);
      await entrar.click();
      await expect.poll(() => intentos.length).toBe(pin === "2222" ? 3 : 4);
    }
    // el quinto: bloqueado, y el aviso queda aunque se siga tocando
    await marcarPin(page, "4444");
    await entrar.click();
    const bloqueo = page.locator('[role="alert"][data-tipo="bloqueo"]');
    await expect(bloqueo).toHaveText(MENSAJE_BLOQUEO);
    await marcarPin(page, PIN_BUENO);
    await expect(bloqueo).toBeVisible();
    await entrar.click();
    await expect.poll(() => intentos.length).toBe(6);
    await expect(page).toHaveURL(/\/login\/pin$/);
  });

  test("con el PIN bueno entra a la pantalla del mozo; «Cambiar de mozo» vuelve al teclado", async ({ page }) => {
    const { intentos } = await abrirPin(page, { token: "token-guardado" });
    // el nombre del local sale de localStorage: recién ahí la página escucha el teclado
    await expect(page.getByTestId("pin-local")).toBeVisible();
    await page.keyboard.type(PIN_BUENO, { delay: 60 });
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/mozo$/, { timeout: 15_000 });
    // manda el token del dispositivo, así el backend cuenta los intentos por dispositivo
    expect(intentos[0]).toEqual({ telefonoLocal: TEL_DEMO, pin: PIN_BUENO, dispositivo: "token-guardado" });
    await expect(page.getByRole("list", { name: "Mesas del salón" })).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => localStorage.getItem("dio_burger_token"))).toBeTruthy();
    // y guarda el token nuevo que devolvió el backend junto al local vinculado
    const vinculo = JSON.parse((await page.evaluate(() => localStorage.getItem("platto_local_dispositivo"))) ?? "{}");
    expect(vinculo).toMatchObject({ telefonoLocal: TEL_DEMO, token: TOKEN_DISPOSITIVO_NUEVO });

    await page.getByRole("button", { name: "Cambiar de mozo" }).click();
    await expect(page).toHaveURL(/\/login\/pin$/);
    // la sesión se cerró pero el dispositivo sigue vinculado al local
    await expect(page.getByTestId("pin-local")).toHaveText("Local: Dio Gourmet Recoleta");
    expect(await page.evaluate(() => localStorage.getItem("dio_burger_token"))).toBeNull();
  });
});

async function abrirPersonal(page: Page) {
  const llamadas: Llamada[] = [];
  const personal = [
    { id: 3, username: "mozo_recoleta", rol: "ROLE_MOZO", puedePin: true, tienePin: true },
    { id: 4, username: "mostrador_recoleta", rol: "ROLE_MOSTRADOR", puedePin: true, tienePin: false },
    { id: 5, username: "cocina_recoleta", rol: "ROLE_COCINA", puedePin: false, tienePin: false },
  ];
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      if (path === "/admin/personal") return personal;
      const m = path.match(/^\/admin\/personal\/(\d+)\/pin$/);
      if (!m) return undefined;
      const persona = personal.find((p) => p.id === Number(m[1]))!;
      const body = (route.request().postDataJSON() ?? null) as { pin?: string } | null;
      llamadas.push({ path: `${metodo} ${path}`, body });
      if (metodo === "PUT" && body?.pin === "1234") {
        void responderJson(route, { message: "Ese PIN ya lo usa otra persona del local. Elegí otro." }, 409);
        return MANEJADA;
      }
      persona.tienePin = metodo === "PUT";
      return { ...persona };
    },
  });
  await page.goto("/admin/personal");
  await expect(page.getByRole("list", { name: "Personal del local" })).toBeVisible({ timeout: 30_000 });
  return { llamadas };
}

test.describe("Admin — personal y PIN", () => {
  test("define, rechaza un PIN repetido y quita el PIN", async ({ page }) => {
    const { llamadas } = await abrirPersonal(page);

    const cocina = page.getByTestId("persona-cocina_recoleta");
    await expect(cocina).toContainText("Sin PIN (cocina no usa)");
    await expect(cocina.getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("persona-mozo_recoleta")).toContainText("Con PIN");

    await page.getByRole("button", { name: "Definir PIN de mostrador_recoleta" }).click();
    const dialogo = page.getByRole("dialog", { name: "PIN de mostrador_recoleta" });
    const campo = dialogo.getByLabel("PIN nuevo");

    // solo números, de 4 a 6
    await campo.fill("12a");
    await expect(campo).toHaveValue("12");
    await dialogo.getByRole("button", { name: "Guardar PIN" }).click();
    await expect(dialogo.getByRole("alert")).toContainText("de 4 a 6 números");
    expect(llamadas).toHaveLength(0);

    await campo.fill("1234");
    await dialogo.getByRole("button", { name: "Guardar PIN" }).click();
    await expect(dialogo.getByRole("alert")).toContainText("ya lo usa otra persona");
    await expect(dialogo).toBeVisible();

    await campo.fill("5678");
    await dialogo.getByRole("button", { name: "Guardar PIN" }).click();
    await expect(page.getByText("PIN de mostrador_recoleta guardado")).toBeVisible();
    await expect(page.getByTestId("persona-mostrador_recoleta")).toContainText("Con PIN");

    await page.getByRole("button", { name: "Quitar PIN de mozo_recoleta" }).click();
    await page.getByRole("alertdialog", { name: "¿Quitar el PIN de mozo_recoleta?" }).getByRole("button", { name: "Quitar PIN" }).click();
    await expect(page.getByTestId("persona-mozo_recoleta")).toContainText("Sin PIN");

    expect(llamadas).toEqual([
      { path: "PUT /admin/personal/4/pin", body: { pin: "1234" } },
      { path: "PUT /admin/personal/4/pin", body: { pin: "5678" } },
      { path: "DELETE /admin/personal/3/pin", body: null },
    ]);
  });
});

test.describe("Admin — propinas en reportes", () => {
  test("total, mesas con propina, % promedio y tabla por mozo", async ({ page }) => {
    await sesionSimulada(page, "ROLE_ADMIN");
    await simularApi(page);
    await page.goto("/admin/reportes");

    const bloque = page.getByTestId("reporte-propinas");
    await expect(bloque.getByRole("heading", { name: "Propinas" })).toBeVisible({ timeout: 30_000 });
    await expect(bloque.getByTestId("propinas-total")).toHaveText(/\$\s?8\.700/);
    await expect(bloque).toContainText("3 de 5");
    await expect(bloque).toContainText("10,3 %");
    const tabla = bloque.getByRole("table", { name: "Propinas por mozo" });
    await expect(tabla.locator("tbody tr")).toHaveCount(3);
    await expect(tabla.locator("tbody tr").first()).toContainText("mozo_recoleta");
    await expect(tabla).toContainText("Sin registrar");
  });
});

for (const esquema of ESQUEMAS) {
  test.describe(`PIN, personal y propinas — accesibilidad AA, modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema });

    test("teclado del PIN con el aviso de PIN incorrecto", async ({ page }) => {
      await abrirPin(page);
      await marcarPin(page, "1357");
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.locator('[role="alert"][data-tipo="pin"]')).toBeVisible();
      await auditar(page, { contexto: "/login/pin (PIN incorrecto)" });
    });

    test("personal y propinas", async ({ page }) => {
      await abrirPersonal(page);
      await auditar(page, { contexto: "/admin/personal", include: "main" });
      await page.getByRole("button", { name: "Definir PIN de mostrador_recoleta" }).click();
      await expect(page.getByRole("dialog", { name: "PIN de mostrador_recoleta" })).toBeVisible();
      await page.waitForTimeout(300);
      await auditar(page, { contexto: "/admin/personal (PIN)" });
      await page.keyboard.press("Escape");

      await page.goto("/admin/reportes");
      await expect(page.getByTestId("propinas-total")).toBeVisible({ timeout: 30_000 });
      await auditar(page, { contexto: "/admin/reportes (propinas)", include: '[data-testid="reporte-propinas"]' });
    });
  });
}

// --- Lógica pura ----------------------------------------------------------

test.describe("lib/auth/pin", () => {
  test("formato, teclado y envío automático", () => {
    expect(pinValido("1234")).toBe(true);
    expect(pinValido("123456")).toBe(true);
    expect(pinValido("123")).toBe(false);
    expect(pinValido("1234567")).toBe(false);
    expect(pinValido("12a4")).toBe(false);

    expect(agregarDigito("12", "3")).toBe("123");
    expect(agregarDigito("12", "x")).toBe("12");
    expect(agregarDigito("123456", "7")).toBe("123456");
    expect(borrarDigito("123")).toBe("12");
    expect(borrarDigito("")).toBe("");

    // no se manda solo con 4 o 5: el dispositivo no sabe de qué largo es cada PIN
    expect(debeEnviarse("1234")).toBe(false);
    expect(debeEnviarse("12345")).toBe(false);
    expect(debeEnviarse("123456")).toBe(true);
  });
});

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

test.describe("lib/salon/division", () => {
  test("partes iguales en pesos enteros: la última absorbe el redondeo", () => {
    expect(dividirEnPartes(27000, 3)).toEqual([9000, 9000, 9000]);
    expect(dividirEnPartes(10000, 3)).toEqual([3333, 3333, 3334]);
    expect(dividirEnPartes(1000.5, 2)).toEqual([500, 500.5]);
    // fuera de rango se acota a 2..10
    expect(dividirEnPartes(100, 1)).toHaveLength(PARTES_MIN);
    expect(dividirEnPartes(100, 50)).toHaveLength(PARTES_MAX);
    for (const n of [2, 3, 7, 10]) {
      const partes = dividirEnPartes(12345.67, n);
      expect(Math.round(partes.reduce((s, p) => s + p, 0) * 100)).toBe(1234567);
    }
  });

  test("lo que falta o sobra, y cuándo se puede confirmar", () => {
    expect(diferencia(27000, [20000, 5000])).toBe(2000);
    expect(diferencia(27000, [20000, 13500])).toBe(-6500);
    expect(diferencia(0.3, [0.1, 0.2])).toBe(0);
    expect(diferencia(27000, [20000, null])).toBeNull();

    expect(divisionCompleta(27000, [20000, 7000])).toBe(true);
    expect(divisionCompleta(27000, [27000, 0])).toBe(false);
    expect(divisionCompleta(27000, [20000, 5000])).toBe(false);
    expect(divisionCompleta(27000, [])).toBe(false);

    expect(montoEditable(9000)).toBe("9000");
    expect(montoEditable(500.5)).toBe("500,50");
  });
});
