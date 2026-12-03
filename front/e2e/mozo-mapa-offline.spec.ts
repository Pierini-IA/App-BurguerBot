import { test, expect, type Page, type Route } from "@playwright/test";
import { sesionSimulada, simularApi, responderJson, MANEJADA } from "./api-simulada";
import { auditar, ESQUEMAS, nombreEsquema } from "./axe";
import {
  CACHE_MAX_CARACTERES,
  colaPorMesa,
  colaReducer,
  esErrorDeRed,
  guardarCache,
  guardarCola,
  horaDeCache,
  leerCache,
  leerCola,
  nuevaEnCola,
  siguienteParaEnviar,
  type Almacen,
  type ComandaEnCola,
} from "../lib/salon/offline";
import {
  CELDA_MAX,
  CELDA_MIN,
  cambiosDelMapa,
  celdaConFlecha,
  choques,
  hayMapa,
  limitesMapa,
  moverMesa,
  normalizarSector,
  primeraCeldaLibre,
  sectoresDe,
  tamCelda,
  type MesaEnMapa,
} from "../lib/salon/mapa";

/**
 * ADR-024 con la API simulada (proyecto `sin-backend`):
 * - mapa del salón: editor del admin (`/admin/mesas`, pestaña Mapa) y vista de mapa del mozo;
 * - modo sin conexión del mozo: mesas y menú desde la caché, cola de comandas con `requestId`,
 *   envío al volver la red y rechazos del servidor que quedan a la vista.
 *
 * "Sin red" se simula abortando las llamadas al backend (el front sigue sirviéndose) y, para los
 * eventos `online`/`offline` del navegador, con `context.setOffline`.
 */

// --- Salón simulado -------------------------------------------------------

const MENU = {
  local: { nombre: "Dio Gourmet Recoleta" },
  modalidadesPermitidas: ["RETIRAR", "DELIVERY"],
  categorias: [
    {
      id: 1,
      nombre: "Hamburguesas",
      productos: [{ id: 11, nombre: "Clásica", precio: 9000, disponible: true, extrasDisponibles: [] }],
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
  items: Array<{ cantidad: number; producto: string; extras: string[]; subtotal: number }>;
}
interface MesaSim {
  id: number;
  numero: number;
  capacidad: number;
  comensales: number | null;
  abiertaEn: string | null;
  mozo: string | null;
  comandas: ComandaSim[];
  posX: number | null;
  posY: number | null;
  forma: string;
  sector: string | null;
}

function salonInicial(conMapa: boolean): MesaSim[] {
  const haceMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const pos = (x: number, y: number) => (conMapa ? { posX: x, posY: y } : { posX: null, posY: null });
  return [
    { id: 1, numero: 1, capacidad: 2, comensales: null, abiertaEn: null, mozo: null, comandas: [], ...pos(0, 0), forma: "CUADRADA", sector: "Salón" },
    {
      id: 2,
      numero: 2,
      capacidad: 4,
      comensales: 3,
      abiertaEn: haceMin(25),
      mozo: "mozo_recoleta",
      comandas: [
        {
          id: 31,
          estado: "LISTO",
          estadoNombre: "Listo",
          horaPedido: haceMin(20),
          total: 18000,
          items: [{ cantidad: 2, producto: "Clásica", extras: [], subtotal: 18000 }],
        },
      ],
      ...pos(2, 0),
      forma: "REDONDA",
      sector: "Salón",
    },
    { id: 4, numero: 4, capacidad: 6, comensales: null, abiertaEn: null, mozo: null, comandas: [], ...pos(3, 2), forma: "RECTANGULAR", sector: "Vereda" },
    // sin ubicar aunque el salón tenga mapa
    { id: 5, numero: 5, capacidad: 2, comensales: null, abiertaEn: null, mozo: null, comandas: [], posX: null, posY: null, forma: "CUADRADA", sector: null },
  ];
}

function vista(m: MesaSim) {
  return {
    id: m.id,
    numero: m.numero,
    capacidad: m.capacidad,
    estado: m.abiertaEn ? "OCUPADA" : "LIBRE",
    comensales: m.comensales,
    abiertaEn: m.abiertaEn,
    mozo: m.mozo,
    total: m.comandas.reduce((s, c) => s + c.total, 0),
    comandas: m.comandas.length,
    comandasListas: m.comandas.filter((c) => c.estado === "LISTO").length,
    posX: m.posX,
    posY: m.posY,
    forma: m.forma,
    sector: m.sector,
  };
}
const detalle = (m: MesaSim) => ({ ...vista(m), comandasDetalle: [...m.comandas].reverse() });

interface Red {
  /** Todas las llamadas al backend fallan sin respuesta. */
  caida: boolean;
  /** El próximo POST de comanda se procesa pero la respuesta se pierde. */
  perderRespuesta: boolean;
  /** Productos que el servidor rechaza con 409 (sin stock). */
  sinStock: Set<number>;
}

interface PostComanda {
  mesaId: number;
  body: Record<string, unknown>;
  /** "ok" = creó la comanda, "repetida" = mismo requestId, "rechazada", "sin-red", "perdida". */
  resultado: string;
}

async function abrirSalon(page: Page, { conMapa = true }: { conMapa?: boolean } = {}) {
  const mesas = salonInicial(conMapa);
  const red: Red = { caida: false, perderRespuesta: false, sinStock: new Set() };
  const posts: PostComanda[] = [];
  const procesados = new Map<string, number>();
  let siguienteComanda = 40;
  const productos = MENU.categorias.flatMap((c) => c.productos);

  const cortar = (route: Route) => {
    void route.abort("internetdisconnected");
    return MANEJADA;
  };

  await sesionSimulada(page, "ROLE_MOZO");
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      const esComanda = metodo === "POST" && /^\/salon\/mesas\/\d+\/comandas$/.test(path);
      if (red.caida) {
        if (esComanda) {
          posts.push({ mesaId: Number(path.split("/")[3]), body: route.request().postDataJSON(), resultado: "sin-red" });
        }
        return cortar(route);
      }
      if (path.startsWith("/menu/")) return MENU;
      if (!path.startsWith("/salon/mesas")) return undefined;
      if (path === "/salon/mesas") return mesas.map(vista);

      const m = path.match(/^\/salon\/mesas\/(\d+)(?:\/(.+))?$/);
      const mesa = m && mesas.find((x) => x.id === Number(m[1]));
      if (!m || !mesa) {
        void responderJson(route, { message: "La mesa no existe" }, 404);
        return MANEJADA;
      }
      if (metodo === "GET") return detalle(mesa);
      if (m[2] !== "comandas") return undefined;

      const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
      const items = (body.items ?? []) as Array<{ productoId: number; cantidad: number }>;
      const requestId = body.requestId as string | undefined;
      // Idempotencia como el backend: mismo requestId → no se crea otra, se devuelve la mesa.
      if (requestId && procesados.has(requestId)) {
        posts.push({ mesaId: mesa.id, body, resultado: "repetida" });
        void responderJson(route, detalle(mesa), 201);
        return MANEJADA;
      }
      const agotado = items.find((it) => red.sinStock.has(it.productoId));
      if (agotado) {
        posts.push({ mesaId: mesa.id, body, resultado: "rechazada" });
        const nombre = productos.find((p) => p.id === agotado.productoId)?.nombre;
        void responderJson(route, { status: 409, message: `Sin stock de ${nombre}` }, 409);
        return MANEJADA;
      }
      if (!mesa.abiertaEn) {
        mesa.abiertaEn = new Date().toISOString();
        mesa.comensales = Number(body.comensales);
        mesa.mozo = "mozo_recoleta";
      }
      const detalleItems = items.map((it) => {
        const p = productos.find((x) => x.id === it.productoId)!;
        return { cantidad: it.cantidad, producto: p.nombre, extras: [], subtotal: p.precio * it.cantidad };
      });
      mesa.comandas.push({
        id: siguienteComanda++,
        estado: "PENDIENTE",
        estadoNombre: "Pendiente",
        horaPedido: new Date().toISOString(),
        total: detalleItems.reduce((s, i) => s + i.subtotal, 0),
        items: detalleItems,
      });
      if (requestId) procesados.set(requestId, mesa.comandas.at(-1)!.id);
      if (red.perderRespuesta) {
        red.perderRespuesta = false;
        posts.push({ mesaId: mesa.id, body, resultado: "perdida" });
        void route.abort("connectionreset");
        return MANEJADA;
      }
      posts.push({ mesaId: mesa.id, body, resultado: "ok" });
      void responderJson(route, detalle(mesa), 201);
      return MANEJADA;
    },
  });

  await page.goto("/mozo");
  await expect(page.getByTestId("resumen-salon")).toBeVisible({ timeout: 30_000 });
  return { mesas, red, posts };
}

const mesa = (page: Page, numero: number) => page.getByTestId(`mesa-${numero}`);

/** Carga una comanda de una Limonada en la mesa y la manda. */
async function mandarLimonada(page: Page, numero: number, { ocupada = false }: { ocupada?: boolean } = {}) {
  await mesa(page, numero).click();
  if (ocupada) {
    // mesa ocupada: primero la cuenta, después "Agregar"
    await page.getByRole("navigation", { name: "Acciones de la mesa" }).getByRole("link", { name: "Agregar" }).click();
  }
  await page.getByRole("button", { name: /^Agregar Limonada/ }).click();
  await page.getByRole("button", { name: /Revisar comanda/ }).click();
  await page.getByRole("button", { name: "Enviar a cocina" }).click();
}

/** Corta la red del backend y espera el aviso. */
async function cortarRed(page: Page, red: Red) {
  red.caida = true;
  await page.reload();
  await expect(page.getByTestId("aviso-sin-conexion")).toBeVisible({ timeout: 30_000 });
}

/** Vuelve la red: además dispara `offline`/`online` en el navegador para no esperar el reintento. */
async function volverRed(page: Page, red: Red) {
  red.caida = false;
  await page.context().setOffline(true);
  await page.context().setOffline(false);
}

// --- Mapa del mozo --------------------------------------------------------

test.describe("Mozo — mapa del salón", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("alterna lista y mapa, con las mismas tarjetas, sectores y la elección recordada", async ({ page }) => {
    await abrirSalon(page);

    const grupo = page.getByRole("group", { name: "Ver las mesas como" });
    await expect(grupo).toBeVisible();
    await expect(page.getByRole("list", { name: "Mesas del salón" })).toBeVisible();
    const nombreEnLista = await mesa(page, 2).evaluate((el) => el.textContent);

    await grupo.getByRole("button", { name: "Mapa" }).click();
    await expect(grupo.getByRole("button", { name: "Mapa" })).toHaveAttribute("aria-pressed", "true");
    const mapa = page.getByRole("list", { name: "Mapa del salón" });
    await expect(mapa).toBeVisible();

    // misma información y mismo nombre accesible que en la lista
    await expect(mapa.getByTestId("mesa-2")).toHaveAttribute("data-estado", "OCUPADA");
    await expect(mapa.getByTestId("mesa-2")).toHaveAccessibleName(/Mesa 2.*1 lista para llevar.*Ocupada.*3 personas/);
    expect(await mesa(page, 2).evaluate((el) => el.textContent)).toBe(nombreEnLista);
    await expect(mapa.getByTestId("mesa-2")).toHaveAttribute("href", "/mozo?mesa=2");
    await expect(mapa.getByTestId("mesa-1")).toHaveAttribute("href", "/mozo?mesa=1&cargar=1");
    // la que no tiene lugar va aparte
    await expect(page.getByRole("list", { name: "Mesas sin ubicar" }).getByTestId("mesa-5")).toBeVisible();

    // blanco táctil de 44 px o más y nada desborda la página a 375 px
    for (const n of [1, 2, 4]) {
      const caja = await mapa.getByTestId(`mesa-${n}`).boundingBox();
      expect(caja!.width).toBeGreaterThanOrEqual(44);
      expect(caja!.height).toBeGreaterThanOrEqual(44);
    }
    const desborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(desborda).toBe(false);

    // sectores
    const sectores = page.getByRole("group", { name: "Filtrar por sector" });
    await sectores.getByRole("button", { name: "Vereda" }).click();
    await expect(mapa.getByTestId("mesa-4")).toBeVisible();
    await expect(mapa.getByTestId("mesa-2")).toHaveCount(0);
    await sectores.getByRole("button", { name: "Todos" }).click();
    await expect(mapa.getByTestId("mesa-2")).toBeVisible();

    // la elección queda en el celular
    await page.reload();
    await expect(page.getByRole("list", { name: "Mapa del salón" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("group", { name: "Ver las mesas como" }).getByRole("button", { name: "Lista" }).click();
    await expect(page.getByRole("list", { name: "Mesas del salón" })).toBeVisible();
  });

  test("si ninguna mesa está ubicada no hay botón de mapa", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("platto:mozo:vista", "mapa"));
    await abrirSalon(page, { conMapa: false });
    await expect(page.getByRole("list", { name: "Mesas del salón" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Ver las mesas como" })).toHaveCount(0);
  });
});

// --- Sin conexión ---------------------------------------------------------

test.describe("Mozo — sin conexión", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("con la red caída muestra lo guardado, encola la comanda y la manda una sola vez al volver", async ({ page }) => {
    const { red, posts, mesas } = await abrirSalon(page);

    // una pasada con red guarda el menú en el celular
    await mesa(page, 1).click();
    await expect(page.getByRole("button", { name: /^Agregar Limonada/ })).toBeVisible();
    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(page.getByTestId("resumen-salon")).toBeVisible();

    await cortarRed(page, red);
    await expect(page.getByTestId("aviso-sin-conexion")).toContainText(/Sin conexión · datos de las \d\d:\d\d/);
    await expect(page.getByTestId("aviso-sin-conexion")).toContainText("Necesitás conexión para cobrar");
    await expect(mesa(page, 2)).toHaveAttribute("data-estado", "OCUPADA");

    // la mesa libre se abre igual: menú guardado y la comanda va a la cola
    await mandarLimonada(page, 1);
    await expect(page.getByText(/la comanda de la mesa 1 quedó guardada/)).toBeVisible();
    await expect(page).toHaveURL(/\/mozo$/);
    await expect(mesa(page, 1)).toHaveAttribute("data-pendiente", "true");
    await expect(mesa(page, 1)).toContainText("Ocupada · sin enviar");
    await expect(mesa(page, 1)).toContainText("1 sin enviar");
    await expect(page.getByTestId("indicador-cola")).toHaveText("1 comanda sin enviar");

    const intento = posts.find((p) => p.resultado === "sin-red")!;
    const requestId = intento.body.requestId as string;
    expect(requestId).toBeTruthy();
    expect(intento.body).toMatchObject({ comensales: 2, items: [{ productoId: 20, cantidad: 1, extrasIds: [] }] });

    // adentro de la mesa se ve aparte, como pendiente
    await mesa(page, 1).click();
    await expect(page.getByTestId("menu-guardado")).toBeVisible();
    const pendiente = page.getByTestId("comanda-sin-enviar");
    await expect(pendiente).toHaveAttribute("data-estado", "PENDIENTE");
    await expect(pendiente).toContainText("Comanda sin enviar");
    await expect(pendiente).toContainText("Esperando señal");
    await expect(pendiente).toContainText("1× Limonada");
    // ya no pregunta cuántos son: la abre la comanda guardada
    await expect(page.getByTestId("comensales")).toHaveCount(0);
    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(page.getByTestId("resumen-salon")).toBeVisible();

    // vuelve la red: sale sola, una vez, con su requestId
    await volverRed(page, red);
    await expect(page.getByText("Comanda guardada de la mesa 1 enviada a cocina")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("indicador-cola")).toHaveCount(0);
    await expect(page.getByTestId("aviso-sin-conexion")).toHaveCount(0);
    await expect(mesa(page, 1)).toHaveAttribute("data-estado", "OCUPADA");
    await expect(mesa(page, 1)).not.toHaveAttribute("data-pendiente", "true");

    const enviadas = posts.filter((p) => p.resultado === "ok");
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0].body.requestId).toBe(requestId);
    expect(mesas.find((m) => m.id === 1)!.comandas).toHaveLength(1);

    // ahora es una comanda normal de la mesa
    await mesa(page, 1).click();
    await expect(page.getByTestId("comanda-40")).toContainText("Limonada");
    await expect(page.getByTestId("comanda-sin-enviar")).toHaveCount(0);
  });

  test("si se pierde la respuesta, el reintento con el mismo requestId no duplica la comanda", async ({ page }) => {
    const { red, posts, mesas } = await abrirSalon(page);
    red.perderRespuesta = true;

    await mandarLimonada(page, 2, { ocupada: true });
    await expect(page.getByText("Comanda guardada de la mesa 2 enviada a cocina")).toBeVisible({ timeout: 20_000 });

    expect(posts.map((p) => p.resultado)).toEqual(["perdida", "repetida"]);
    expect(posts[0].body.requestId).toBe(posts[1].body.requestId);
    expect(mesas.find((m) => m.id === 2)!.comandas).toHaveLength(2);
    await expect(page.getByTestId("indicador-cola")).toHaveCount(0);
  });

  test("un rechazo del servidor se muestra: al enviar directo no se encola y desde la cola queda visible", async ({ page }) => {
    const { red, posts } = await abrirSalon(page);
    red.sinStock.add(20);

    // con red, un 409 es un error de verdad: se muestra y no va a la cola
    await mandarLimonada(page, 1);
    await expect(page.getByRole("dialog", { name: "Comanda de la mesa 1" }).getByRole("alert")).toContainText(
      "Sin stock de Limonada"
    );
    await expect(page.getByTestId("indicador-cola")).toHaveCount(0);
    await page.goto("/mozo");
    await expect(page.getByTestId("resumen-salon")).toBeVisible({ timeout: 30_000 });

    // sin red se encola; al volver, el servidor la rechaza y queda marcada con el motivo
    await cortarRed(page, red);
    await mandarLimonada(page, 2, { ocupada: true });
    await expect(page.getByTestId("indicador-cola")).toHaveText("1 comanda sin enviar");
    // queda en la cuenta de la mesa; se vuelve a las mesas
    await expect(page.getByTestId("comanda-sin-enviar")).toBeVisible();
    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(page.getByTestId("resumen-salon")).toBeVisible();
    await volverRed(page, red);
    await expect(page.getByText(/el local no aceptó la comanda guardada/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("indicador-cola")).toHaveText("1 comanda sin enviar");
    await expect(mesa(page, 2)).toContainText("1 sin enviar");

    await mesa(page, 2).click();
    const rechazada = page.getByTestId("comanda-sin-enviar");
    await expect(rechazada).toHaveAttribute("data-estado", "RECHAZADA");
    await expect(rechazada).toContainText("Rechazada");
    await expect(rechazada.getByRole("alert")).toContainText("El local no la aceptó: Sin stock de Limonada");

    // "Reintentar ahora" vuelve a probar: sigue sin stock
    const antes = posts.filter((p) => p.resultado === "rechazada").length;
    await rechazada.getByRole("button", { name: "Reintentar ahora" }).click();
    await expect.poll(() => posts.filter((p) => p.resultado === "rechazada").length).toBe(antes + 1);
    await expect(rechazada).toHaveAttribute("data-estado", "RECHAZADA");

    // descartar pide confirmación
    await rechazada.getByRole("button", { name: "Descartar" }).click();
    const confirmar = page.getByRole("alertdialog", { name: "¿Descartar la comanda?" });
    await confirmar.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByTestId("comanda-sin-enviar")).toHaveCount(1);
    await rechazada.getByRole("button", { name: "Descartar" }).click();
    await confirmar.getByRole("button", { name: "Descartar comanda" }).click();
    await expect(page.getByTestId("comanda-sin-enviar")).toHaveCount(0);
    await expect(page.getByTestId("indicador-cola")).toHaveCount(0);
  });

  test("la cola sobrevive a recargar la página", async ({ page }) => {
    const { red, posts } = await abrirSalon(page);
    // una pasada con red guarda el menú en el celular
    await mesa(page, 1).click();
    await expect(page.getByRole("button", { name: /^Agregar Limonada/ })).toBeVisible();
    await page.getByRole("link", { name: "Volver a las mesas" }).click();
    await expect(page.getByTestId("resumen-salon")).toBeVisible();
    await cortarRed(page, red);
    await mandarLimonada(page, 1);
    await expect(page.getByTestId("indicador-cola")).toHaveText("1 comanda sin enviar");

    red.caida = false;
    await page.reload();
    await expect(page.getByText("Comanda guardada de la mesa 1 enviada a cocina")).toBeVisible({ timeout: 30_000 });
    expect(posts.filter((p) => p.resultado === "ok")).toHaveLength(1);
  });
});

// --- Editor del admin -----------------------------------------------------

const MESAS_ADMIN = [
  { id: 1, numero: 1, capacidad: 2, disponible: true, posX: 0, posY: 0, forma: "CUADRADA", sector: "Salón" },
  { id: 2, numero: 2, capacidad: 4, disponible: true, posX: 1, posY: 0, forma: "CUADRADA", sector: "Salón" },
  { id: 3, numero: 3, capacidad: 6, disponible: true, posX: null, posY: null, forma: "CUADRADA", sector: null },
];

async function abrirEditor(page: Page) {
  const mesas = MESAS_ADMIN.map((m) => ({ ...m }));
  const puts: Array<Array<Record<string, unknown>>> = [];
  const estado = { responder400: false };
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    rutas: ({ path, metodo, route }) => {
      if (path === "/admin/mesas" && metodo === "GET") return mesas;
      if (path === "/admin/mesas/mapa" && metodo === "PUT") {
        const body = route.request().postDataJSON() as Array<Record<string, unknown>>;
        puts.push(body);
        if (estado.responder400) {
          void responderJson(route, { status: 400, message: "Las mesas 1 y 2 quedaron en el mismo lugar del mapa" }, 400);
          return MANEJADA;
        }
        for (const p of body) Object.assign(mesas.find((m) => m.id === p.id)!, p);
        return mesas;
      }
      return undefined;
    },
  });
  await page.goto("/admin/mesas");
  await expect(page.getByRole("tab", { name: "Lista" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("tab", { name: "Mapa" }).click();
  await expect(page.getByTestId("lienzo-mapa")).toBeVisible();
  return { puts, estado };
}

test.describe("Admin — editor del mapa", () => {
  test("ubica con clic, mueve con el teclado, cambia forma y sector y guarda todo junto", async ({ page }) => {
    const { puts, estado } = await abrirEditor(page);
    const anuncio = page.getByTestId("anuncio-mapa");

    // pestañas con flechas
    await page.getByRole("tab", { name: "Mapa" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Lista" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Mapa" })).toHaveAttribute("aria-selected", "true");

    // la mesa 3 está en la bandeja: se elige y se toca una celda
    await page.getByTestId("bandeja-sin-ubicar").getByRole("button", { name: "Mesa 3" }).click();
    await expect(anuncio).toContainText("Mesa 3 seleccionada, sin ubicar");
    await page.getByTestId("lienzo-mapa").locator(":scope > div").click({ position: { x: 2 * 48 + 24, y: 48 + 24 } });
    await expect(anuncio).toHaveText("Mesa 3 en columna 3, fila 2.");
    await expect(page.getByTestId("mapa-mesa-3")).toHaveAccessibleName(/^Mesa 3 ?, columna 3, fila 2$/);
    await expect(page.getByText("Todas las mesas están en el mapa.")).toBeVisible();

    // teclado: Tab hasta la mesa 1, Enter la elige y las flechas la mueven (cambia de lugar con la 2)
    await page.getByTestId("mapa-mesa-1").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("mapa-mesa-1")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowRight");
    await expect(anuncio).toHaveText("Mesa 1 en columna 2, fila 1; la mesa 2 pasó a su lugar.");
    await page.keyboard.press("ArrowDown");
    await expect(anuncio).toHaveText("Mesa 1 en columna 2, fila 2.");
    await expect(page.getByTestId("mapa-mesa-1")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(anuncio).toHaveText("Mesa 1: ya está en el borde del mapa.");

    // forma y sector en el panel
    const panel = page.getByRole("complementary", { name: "Mesa elegida" });
    await expect(panel.getByRole("heading", { name: "Mesa 1" })).toBeVisible();
    await panel.getByLabel("Forma").selectOption("REDONDA");
    await panel.getByLabel("Sector").fill("  Vereda ");
    await expect(page.getByTestId("cambios-mapa")).toHaveText("3 mesas cambiadas sin guardar");

    await page.getByRole("button", { name: "Guardar mapa" }).click();
    await expect(page.getByText("Mapa del salón guardado")).toBeVisible();
    expect(puts).toHaveLength(1);
    const porId = new Map(puts[0].map((p) => [p.id, p]));
    expect(porId.get(1)).toEqual({ id: 1, posX: 1, posY: 0, forma: "REDONDA", sector: "Vereda" });
    expect(porId.get(2)).toEqual({ id: 2, posX: 0, posY: 0, forma: "CUADRADA", sector: "Salón" });
    expect(porId.get(3)).toEqual({ id: 3, posX: 2, posY: 1, forma: "CUADRADA", sector: null });
    await expect(page.getByTestId("cambios-mapa")).toHaveText("Sin cambios");

    // un 400 del servidor se muestra
    estado.responder400 = true;
    await page.getByTestId("mapa-mesa-3").click();
    await page.keyboard.press("Delete");
    await expect(page.getByTestId("bandeja-sin-ubicar").getByRole("button", { name: "Mesa 3" })).toBeVisible();
    await page.getByRole("button", { name: "Guardar mapa" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "quedaron en el mismo lugar" })).toBeVisible();
  });

  test("en el celular el lienzo scrollea adentro y la página no desborda", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrirEditor(page);
    const lienzo = page.getByTestId("lienzo-mapa");
    const { scroll, ancho } = await lienzo.evaluate((el) => ({ scroll: el.scrollWidth, ancho: el.clientWidth }));
    expect(scroll).toBeGreaterThan(ancho);
    const desborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(desborda).toBe(false);
  });
});

// --- Accesibilidad ---------------------------------------------------------

for (const esquema of ESQUEMAS) {
  test.describe(`Mapa y sin conexión — accesibilidad AA, modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema, viewport: { width: 390, height: 844 } });

    test("mapa del mozo, aviso sin conexión, comanda pendiente y rechazada", async ({ page }) => {
      const { red } = await abrirSalon(page);
      await page.getByRole("group", { name: "Ver las mesas como" }).getByRole("button", { name: "Mapa" }).click();
      await expect(page.getByRole("list", { name: "Mapa del salón" })).toBeVisible();
      await auditar(page, { contexto: "/mozo (mapa)" });

      await mesa(page, 1).click();
      await expect(page.getByRole("button", { name: /^Agregar Limonada/ })).toBeVisible();
      await page.getByRole("link", { name: "Volver a las mesas" }).click();
      await expect(page.getByTestId("resumen-salon")).toBeVisible();

      await cortarRed(page, red);
      red.sinStock.add(20);
      await mandarLimonada(page, 1);
      await expect(mesa(page, 1)).toHaveAttribute("data-pendiente", "true");
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
      await auditar(page, { contexto: "/mozo (mapa sin conexión, mesa pendiente)" });

      await mesa(page, 1).click();
      await expect(page.getByTestId("comanda-sin-enviar")).toBeVisible();
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
      await auditar(page, { contexto: "/mozo (comanda sin enviar)" });

      await volverRed(page, red);
      await expect(page.getByTestId("comanda-sin-enviar")).toHaveAttribute("data-estado", "RECHAZADA", { timeout: 20_000 });
      await page.waitForTimeout(500);
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
      await auditar(page, { contexto: "/mozo (comanda rechazada)" });
    });

    test("editor del mapa del admin", async ({ page }) => {
      await abrirEditor(page);
      await page.getByTestId("mapa-mesa-1").click();
      await auditar(page, { contexto: "/admin/mesas (mapa)", include: "main" });
    });
  });
}

// --- Lógica pura ----------------------------------------------------------

function almacenEnMemoria(): Almacen & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => void datos.set(k, v),
    removeItem: (k) => void datos.delete(k),
  };
}

test.describe("lib/salon/offline", () => {
  test("error de red: sin respuesta sí; 4xx/5xx y cancelados no", () => {
    expect(esErrorDeRed({ isAxiosError: true, code: "ERR_NETWORK" })).toBe(true);
    expect(esErrorDeRed({ isAxiosError: true, code: "ECONNABORTED" })).toBe(true);
    expect(esErrorDeRed({ isAxiosError: true, response: { status: 409 } })).toBe(false);
    expect(esErrorDeRed({ isAxiosError: true, response: { status: 500 } })).toBe(false);
    expect(esErrorDeRed({ isAxiosError: true, code: "ERR_CANCELED" })).toBe(false);
    expect(esErrorDeRed(new TypeError("Failed to fetch"))).toBe(true);
    expect(esErrorDeRed(new Error("otra cosa"))).toBe(false);
    expect(esErrorDeRed(null)).toBe(false);
  });

  test("caché: guarda con la hora, lee, tolera basura y no guarda lo enorme", () => {
    const a = almacenEnMemoria();
    const hora = new Date(2026, 11, 3, 21, 5).getTime();
    expect(guardarCache(a, "k", [{ id: 1 }], hora)).toBe(true);
    expect(leerCache<Array<{ id: number }>>(a, "k")).toEqual({ guardadoEn: hora, datos: [{ id: 1 }] });
    expect(horaDeCache(hora)).toBe("21:05");

    a.setItem("rota", "{no es json");
    expect(leerCache(a, "rota")).toBeNull();
    a.setItem("sin-hora", JSON.stringify({ datos: [] }));
    expect(leerCache(a, "sin-hora")).toBeNull();
    expect(leerCache(a, "no-existe")).toBeNull();
    expect(leerCache(null, "k")).toBeNull();

    // demasiado grande: no se guarda y se borra la vieja
    expect(guardarCache(a, "k", "x".repeat(CACHE_MAX_CARACTERES))).toBe(false);
    expect(leerCache(a, "k")).toBeNull();

    // almacenamiento lleno o bloqueado: no rompe
    const lleno: Almacen = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    expect(guardarCache(lleno, "k", [1])).toBe(false);
    expect(leerCache(lleno, "k")).toBeNull();
    expect(guardarCola(lleno, "c", [{} as never])).toBe(false);
    expect(leerCola(lleno, "c")).toEqual([]);
  });

  test("cola: encolar, mandar de a una en orden, rechazos que quedan y descartar", () => {
    const cuerpo = { comensales: 2, items: [{ productoId: 20, cantidad: 1, extrasIds: [] }] };
    const a = nuevaEnCola({ id: "a", mesaId: 1, mesaNumero: 1, cuerpo, resumen: [{ cantidad: 1, producto: "Limonada" }], total: 3500, ahora: 1 });
    const b = nuevaEnCola({ id: "b", mesaId: 2, mesaNumero: 2, cuerpo: { items: cuerpo.items }, resumen: [], total: 3500, ahora: 2 });
    expect(a.cuerpo.requestId).toBe("a");
    expect(a.abreMesa).toBe(true);
    expect(b.abreMesa).toBe(false);

    let cola: ComandaEnCola[] = [];
    cola = colaReducer(cola, { tipo: "encolar", comanda: a });
    cola = colaReducer(cola, { tipo: "encolar", comanda: b });
    cola = colaReducer(cola, { tipo: "encolar", comanda: a }); // repetida: no se duplica
    expect(cola.map((c) => c.id)).toEqual(["a", "b"]);

    expect(siguienteParaEnviar(cola)?.id).toBe("a");
    cola = colaReducer(cola, { tipo: "enviando", id: "a" });
    expect(siguienteParaEnviar(cola)).toBeNull(); // de a una
    cola = colaReducer(cola, { tipo: "fallaRed", id: "a" });
    expect(cola[0]).toMatchObject({ estado: "PENDIENTE", intentos: 1 });

    cola = colaReducer(cola, { tipo: "enviando", id: "a" });
    cola = colaReducer(cola, { tipo: "rechazada", id: "a", error: "Sin stock" });
    expect(cola[0]).toMatchObject({ estado: "RECHAZADA", error: "Sin stock", intentos: 2 });
    // una rechazada no frena a las demás ni se reintenta sola
    expect(siguienteParaEnviar(cola)?.id).toBe("b");
    cola = colaReducer(cola, { tipo: "enviando", id: "b" });
    cola = colaReducer(cola, { tipo: "enviada", id: "b" });
    expect(siguienteParaEnviar(cola)).toBeNull();

    cola = colaReducer(cola, { tipo: "reintentar", id: "a" });
    expect(cola[0]).toMatchObject({ estado: "PENDIENTE", error: undefined });

    const porMesa = colaPorMesa([...cola, { ...b, id: "c", mesaId: 1, estado: "RECHAZADA" }]);
    expect(porMesa.get(1)).toMatchObject({ rechazadas: 1, total: 7000, comensales: 2 });
    expect(porMesa.get(1)!.comandas).toHaveLength(2);

    cola = colaReducer(cola, { tipo: "descartar", id: "a" });
    expect(cola).toEqual([]);
  });

  test("cola guardada: se lee igual y lo que quedó enviando vuelve a pendiente", () => {
    const a = almacenEnMemoria();
    const c = nuevaEnCola({ id: "x", mesaId: 1, mesaNumero: 1, cuerpo: { items: [] }, resumen: [], total: 0, ahora: 1 });
    guardarCola(a, "cola", [{ ...c, estado: "ENVIANDO" }]);
    expect(leerCola(a, "cola")).toEqual([{ ...c, estado: "PENDIENTE" }]);
    guardarCola(a, "cola", []);
    expect(a.datos.has("cola")).toBe(false);
    a.setItem("cola", JSON.stringify([{ basura: true }, c]));
    expect(leerCola(a, "cola").map((x) => x.id)).toEqual(["x"]);
  });
});

test.describe("lib/salon/mapa", () => {
  const m = (id: number, posX: number | null, posY: number | null, sector: string | null = null): MesaEnMapa => ({
    id,
    numero: id,
    posX,
    posY,
    sector,
    forma: "CUADRADA",
  });

  test("celda: se ajusta al ancho entre el mínimo táctil y el máximo", () => {
    expect(CELDA_MIN - 8).toBeGreaterThanOrEqual(44);
    expect(tamCelda(343, 4)).toBe(85);
    expect(tamCelda(343, 10)).toBe(CELDA_MIN);
    expect(tamCelda(2000, 3)).toBe(CELDA_MAX);
    expect(tamCelda(0, 3)).toBe(CELDA_MIN);
  });

  test("límites, sectores y si hay mapa", () => {
    const mesas = [m(1, 2, 1, "Salón"), m(2, 5, 3, " Vereda"), m(3, null, null, "Salón")];
    expect(hayMapa(mesas)).toBe(true);
    expect(hayMapa([m(1, null, null)])).toBe(false);
    expect(limitesMapa(mesas)).toEqual({ x0: 2, y0: 1, columnas: 4, filas: 3 });
    expect(limitesMapa([m(1, null, null)])).toBeNull();
    expect(sectoresDe(mesas)).toEqual(["Salón", "Vereda"]);
    expect(normalizarSector("  Patio   del fondo ")).toBe("Patio del fondo");
    expect(normalizarSector("   ")).toBeNull();
  });

  test("mover: a celda libre, intercambio con otra mesa, a la bandeja y desde la bandeja", () => {
    const mesas = [m(1, 0, 0), m(2, 1, 0), m(3, null, null)];
    expect(moverMesa(mesas, 1, { x: 4, y: 4 }).find((x) => x.id === 1)).toMatchObject({ posX: 4, posY: 4 });

    const cambio = moverMesa(mesas, 1, { x: 1, y: 0 });
    expect(cambio.find((x) => x.id === 1)).toMatchObject({ posX: 1, posY: 0 });
    expect(cambio.find((x) => x.id === 2)).toMatchObject({ posX: 0, posY: 0 });
    expect(choques(cambio)).toEqual([]);

    // desde la bandeja a una celda ocupada: la otra queda sin ubicar
    const desdeBandeja = moverMesa(mesas, 3, { x: 0, y: 0 });
    expect(desdeBandeja.find((x) => x.id === 1)).toMatchObject({ posX: null, posY: null });
    expect(moverMesa(mesas, 2, null).find((x) => x.id === 2)).toMatchObject({ posX: null, posY: null });

    expect(choques([m(1, 0, 0), m(2, 0, 0)])).toEqual([[1, 2]]);
    expect(primeraCeldaLibre(mesas)).toEqual({ x: 2, y: 0 });
  });

  test("flechas: se mueven una celda y no salen de la grilla", () => {
    expect(celdaConFlecha({ x: 0, y: 0 }, "ArrowRight")).toEqual({ x: 1, y: 0 });
    expect(celdaConFlecha({ x: 0, y: 0 }, "ArrowLeft")).toBeNull();
    expect(celdaConFlecha({ x: 23, y: 15 }, "ArrowDown")).toBeNull();
    expect(celdaConFlecha({ x: 3, y: 3 }, "Enter")).toBeNull();
  });

  test("cambios del mapa: solo lo que se movió o se editó", () => {
    const antes = [m(1, 0, 0, "Salón"), m(2, 1, 0)];
    expect(cambiosDelMapa(antes, antes)).toEqual([]);
    expect(cambiosDelMapa(antes, [{ ...antes[0], sector: " Salón " }, antes[1]])).toEqual([]);
    expect(cambiosDelMapa(antes, [antes[0], { ...antes[1], forma: "REDONDA" }]).map((x) => x.id)).toEqual([2]);
  });
});
