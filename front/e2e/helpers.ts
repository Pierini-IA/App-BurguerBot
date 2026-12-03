import { Page, APIRequestContext, expect } from "@playwright/test";

export const API = `${process.env.E2E_API_ORIGIN ?? "http://localhost:8080"}/api`;

export const CUENTAS = {
  superadmin: { username: "superadmin", password: "SuperAdmin123!" },
  // Burger Express Centro — plan BÁSICO (sin bot, sin reservas, sin reportes)
  adminCentro: { username: "admin_centro", password: "Admin123!", tel: "+5491112345678" },
  // Dio Burger & Pizza Palermo — plan ESTÁNDAR (bot + reservas, sin reportes)
  adminPalermo: { username: "admin_palermo", password: "Admin123!", tel: "+5491187654321" },
  cocinaPalermo: { username: "cocina_palermo", password: "Cocina123!", tel: "+5491187654321" },
  // Dio Gourmet Recoleta — plan PREMIUM (todas las features)
  adminRecoleta: { username: "admin_recoleta", password: "Admin123!", tel: "+5491198765432" },
  cocinaRecoleta: { username: "cocina_recoleta", password: "Cocina123!", tel: "+5491198765432" },
  // Usuarios MOSTRADOR del seed (uno por local)
  mostradorCentro: { username: "mostrador_centro", password: "Mostrador123!", tel: "+5491112345678" },
  mostradorPalermo: { username: "mostrador_palermo", password: "Mostrador123!", tel: "+5491187654321" },
  mostradorRecoleta: { username: "mostrador_recoleta", password: "Mostrador123!", tel: "+5491198765432" },
  // Usuarios MOZO del seed (uno por local; ADR-019)
  mozoPalermo: { username: "mozo_palermo", password: "Mozo123!", tel: "+5491187654321" },
  mozoRecoleta: { username: "mozo_recoleta", password: "Mozo123!", tel: "+5491198765432" },
};

type Cuenta = { username: string; password: string };
type CuentaLocal = Cuenta & { tel: string };

export const uniq = () => Math.random().toString(36).slice(2, 7);

/** Header de autorización para las llamadas de preparación por API. */
export async function authHeaders(request: APIRequestContext, cuenta: Cuenta) {
  return { Authorization: `Bearer ${await tokenApi(request, cuenta)}` };
}

/**
 * Asegura que exista un usuario del seed. Una base creada antes de que el seed lo trajera
 * (ej. los MOSTRADOR o los MOZO) no lo tiene: se crea por la API de superadmin.
 * 400 = ya existe (el username está tomado), que es el caso normal.
 */
export async function asegurarUsuario(request: APIRequestContext, cuenta: CuentaLocal, rol: string) {
  const res = await request.post(`${API}/superadmin/usuarios`, {
    headers: await authHeaders(request, CUENTAS.superadmin),
    data: { username: cuenta.username, password: cuenta.password, rol, telefonoLocal: cuenta.tel },
  });
  expect([200, 201, 400], `asegurar usuario ${cuenta.username} (status ${res.status()})`).toContain(res.status());
}

/**
 * Navegación horizontal del panel: las secciones van en la barra superior y las pantallas,
 * en los subtabs de la sección abierta (ej. Reportes es un subtab de "Negocio").
 */
export function seccionNav(page: Page, nombre: string) {
  return page
    .getByRole("navigation", { name: "Navegación principal" })
    .filter({ visible: true })
    .getByRole("link", { name: nombre, exact: true });
}

/** Subtab de la sección abierta. El nombre puede traer un badge (ej. "Reportes PREMIUM"). */
export function subtabNav(page: Page, nombre: string) {
  return page
    .getByRole("navigation", { name: /^Pantallas de / })
    .getByRole("link", { name: new RegExp(`^${nombre}(\\s|$)`) });
}

/** Inicia sesión por la UI y espera el redirect según rol. */
export async function login(page: Page, cuenta: { username: string; password: string }, esperaUrl: RegExp) {
  // arrancar siempre desde una sesión limpia (evita el redirect de /login si ya hay sesión)
  await page.goto("/login");
  await page.evaluate(() => {
    try {
      localStorage.clear();
    } catch {
      /* noop */
    }
  });
  await page.goto("/login");
  await page.getByLabel("Usuario", { exact: true }).fill(cuenta.username);
  await page.getByLabel("Contraseña", { exact: true }).fill(cuenta.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(esperaUrl, { timeout: 20_000 });
}

/** El admin de cada local (para seedear pedidos cuando el test es de un rol COCINA). */
export function adminDe(tel: string) {
  if (tel === CUENTAS.adminCentro.tel) return CUENTAS.adminCentro;
  if (tel === CUENTAS.adminPalermo.tel) return CUENTAS.adminPalermo;
  return CUENTAS.adminRecoleta;
}

/** Token JWT vía API (para seed y para inyectar sesión sin pasar por el form). */
export async function tokenApi(request: APIRequestContext, cuenta: { username: string; password: string }) {
  // solo usuario y contraseña: las cuentas de CUENTAS traen también el teléfono del local
  const res = await request.post(`${API}/auth/login`, { data: { username: cuenta.username, password: cuenta.password } });
  expect(res.ok(), `login API de ${cuenta.username} (status ${res.status()})`).toBeTruthy();
  return (await res.json()).token as string;
}

/**
 * Pedidos creados por `seedPedido` en este worker, para cancelarlos al final del test
 * (`limpiarPedidos`). Así los tableros de cocina y mostrador no acumulan pedidos activos de
 * corridas anteriores y el stock vuelve (cancelar restaura el stock de la receta).
 */
const pedidosCreados: Array<{ id: number; tel: string }> = [];

/** Registra un pedido creado fuera de `seedPedido` (ej. desde la UI) para limpiarlo después. */
export function registrarPedido(id: number, tel: string) {
  pedidosCreados.push({ id, tel });
}

/**
 * Cancela por API (como ADMIN del local) los pedidos que creó el test. Los que ya no admiten
 * cancelarse (entregados o cancelados por el propio test) devuelven 409 y se ignoran.
 */
export async function limpiarPedidos(request: APIRequestContext) {
  const pendientes = pedidosCreados.splice(0);
  for (const { id, tel } of pendientes) {
    try {
      await request.patch(`${API}/cocina/pedidos/${id}/estado?nuevoEstado=CANCELADO`, {
        headers: await authHeaders(request, adminDe(tel)),
      });
    } catch {
      /* limpieza de mejor esfuerzo: no hace fallar el test */
    }
  }
}

/** Crea un pedido de prueba por API y devuelve el pedido creado. */
export async function seedPedido(
  request: APIRequestContext,
  cuenta: { tel: string },
  opts: { modalidad?: "RETIRAR" | "DELIVERY"; cantidad?: number } = {}
) {
  // el listado de productos requiere ADMIN; si el test es de COCINA, usamos el admin del local
  const admin = adminDe(cuenta.tel);
  const headers = await authHeaders(request, admin);
  const prodsRes = await request.get(`${API}/admin/productos?telefonoLocal=${encodeURIComponent(cuenta.tel)}`, {
    headers,
  });
  expect(prodsRes.ok(), `listar productos (status ${prodsRes.status()})`).toBeTruthy();
  const lista = (await prodsRes.json()) as Array<{ id: number; estaAgotado?: boolean; esExtra?: boolean }>;
  // Disponibles primero. Si uno se quedó sin stock en la base (corridas anteriores o la demo),
  // se prueba con el siguiente en vez de fallar.
  const vendibles = lista.filter((p) => !p.esExtra);
  const candidatos = [...vendibles.filter((p) => !p.estaAgotado), ...vendibles.filter((p) => p.estaAgotado)];
  expect(candidatos.length, "hay al menos un producto para el pedido").toBeGreaterThan(0);

  let ultimo = "";
  for (const producto of candidatos) {
    const res = await request.post(`${API}/local/pedido?telefonoLocal=${encodeURIComponent(cuenta.tel)}`, {
      headers,
      data: {
        requestId: "e2e-" + Date.now() + "-" + uniq(),
        cliente: { nombre: "E2E " + uniq(), telefono: "+54911" + String(Date.now()).slice(-8) },
        modalidad: opts.modalidad ?? "RETIRAR",
        direccionEnvio: opts.modalidad === "DELIVERY" ? "Calle Falsa 123" : undefined,
        medioPago: "EFECTIVO",
        items: [{ productoId: producto.id, cantidad: opts.cantidad ?? 2, extrasIds: [] }],
      },
    });
    if (res.ok()) {
      const pedido = await res.json();
      registrarPedido(pedido.id, cuenta.tel);
      return pedido;
    }
    ultimo = `status ${res.status()}: ${await res.text()}`;
    // 4xx de modalidad deshabilitada o validación general: no depende del producto, no insistir
    if (/modalidad/i.test(ultimo)) break;
  }
  throw new Error(`No se pudo crear el pedido de prueba (${ultimo})`);
}

/** Falla el test si hay errores en consola (más allá de ruido conocido). */
export function vigilarConsola(page: Page): string[] {
  const errores: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const t = msg.text();
    if (/Failed to load resource|favicon|net::ERR_|WebSocket connection|Download the React DevTools/i.test(t)) return;
    errores.push(t);
  });
  page.on("pageerror", (err) => errores.push("pageerror: " + err.message));
  return errores;
}

export async function assertSinErrores(errores: string[]) {
  expect(errores, `errores de consola:\n${errores.join("\n")}`).toHaveLength(0);
}
