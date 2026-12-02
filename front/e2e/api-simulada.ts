import { test, type Page, type Route } from "@playwright/test";
import { fakeJwt } from "./jwt";

/**
 * Sesión y API simuladas para los specs que no necesitan el backend.
 *
 * - `sesionSimulada` deja la sesión igual que el login real: cookie `platto_session`
 *   (la lee `middleware.ts`), el token en localStorage y el store persistido de Zustand.
 * - `simularApi` intercepta en el navegador todo lo que va al backend y responde con datos
 *   demo coherentes para cada pantalla. Cada spec puede pisar rutas puntuales con `rutas`.
 *
 * Los specs que sí usan el backend real siguen con `helpers.ts` (`login`, `seedPedido`).
 */

export const API_ORIGIN = process.env.E2E_API_ORIGIN ?? "http://localhost:8080";
export const TEL_DEMO = "+5491198765432";

export type RolSimulado = "ROLE_SUPERADMIN" | "ROLE_ADMIN" | "ROLE_COCINA" | "ROLE_MOSTRADOR";
export type PlanSimulado = "BASICO" | "ESTANDAR" | "PREMIUM";

const FEATURES: Record<PlanSimulado, string[]> = {
  BASICO: [],
  ESTANDAR: ["SISTEMA_RESERVAS", "BOT_WHATSAPP"],
  PREMIUM: ["SISTEMA_RESERVAS", "BOT_WHATSAPP", "REPORTES_AVANZADOS"],
};

const USUARIO_POR_ROL: Record<RolSimulado, string> = {
  ROLE_SUPERADMIN: "superadmin",
  ROLE_ADMIN: "admin_recoleta",
  ROLE_COCINA: "cocina_recoleta",
  ROLE_MOSTRADOR: "mostrador_recoleta",
};

/** Inyecta una sesión del rol pedido antes de navegar (la firma del JWT es falsa: el proxy no la verifica). */
export async function sesionSimulada(
  page: Page,
  rol: RolSimulado,
  opciones: { username?: string; telefonoLocal?: string } = {}
) {
  const token = fakeJwt(rol);
  const username = opciones.username ?? USUARIO_POR_ROL[rol];
  const telefonoLocal = rol === "ROLE_SUPERADMIN" ? undefined : (opciones.telefonoLocal ?? TEL_DEMO);
  const baseURL = test.info().project.use.baseURL ?? "http://localhost:3000";
  await page.context().addCookies([{ name: "platto_session", value: token, url: baseURL }]);
  await page.addInitScript(
    ({ token, user }) => {
      localStorage.setItem("dio_burger_token", token);
      localStorage.setItem("auth-storage", JSON.stringify({ state: { token, user, isAuthenticated: true }, version: 0 }));
    },
    { token, user: { username, rol, telefonoLocal } }
  );
}

// ---------------------------------------------------------------------------
// Datos demo
// ---------------------------------------------------------------------------

export type EstadoPedido =
  | "PENDIENTE"
  | "CONFIRMADO"
  | "EN_PREPARACION"
  | "LISTO"
  | "EN_CAMINO"
  | "ENTREGADO"
  | "CANCELADO";

function hoyA(h: number, m: number) {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

const hoy = () => new Date().toISOString().slice(0, 10);

export function pedidoDemo(id: number, estado: EstadoPedido, extra: Record<string, unknown> = {}) {
  return {
    id,
    estado,
    modalidad: "RETIRAR",
    origenPedido: "LOCAL",
    horaPedido: hoyA(12, id % 60),
    medioPago: "EFECTIVO",
    total: 1000 * id,
    cliente: { id, nombre: `Cliente ${id}`, telefono: `+54911000${id}` },
    items: [
      {
        id: id * 10,
        cantidad: 1,
        producto: { id: 1, nombre: "Hamburguesa", precio: 1000 * id },
        extrasSeleccionados: [],
      },
    ],
    ...extra,
  };
}

/** Un pedido por columna de cocina/mostrador y algunos cerrados para el panel. */
export function pedidosDemo() {
  return [
    pedidoDemo(1, "PENDIENTE"),
    pedidoDemo(2, "EN_PREPARACION"),
    pedidoDemo(3, "LISTO"),
    pedidoDemo(4, "ENTREGADO"),
    pedidoDemo(5, "CANCELADO"),
    pedidoDemo(6, "LISTO", {
      modalidad: "DELIVERY",
      origenPedido: "BOT",
      direccionEnvio: "Av. Siempreviva 742",
      cliente: { id: 6, nombre: "Lisa Simpson", telefono: "+5491155550000" },
      items: [
        {
          id: 60,
          cantidad: 2,
          producto: { id: 7, nombre: "Doble cheddar", precio: 4000 },
          subtotal: 9300,
          extrasSeleccionados: [{ extra: { id: 1, nombre: "Panceta", precioAdicional: 450 } }],
        },
      ],
      total: 9300,
    }),
  ];
}

function miLocal(plan: PlanSimulado) {
  return {
    localId: 3,
    nombre: "Dio Gourmet Recoleta",
    direccion: "Av. Alvear 1234",
    telefono: TEL_DEMO,
    planSuscripcion: plan,
    planNombre: plan === "BASICO" ? "Básico" : plan === "ESTANDAR" ? "Estándar" : "Premium",
    planActivo: true,
    features: FEATURES[plan],
  };
}

const CONFIGURACION = {
  horaApertura: "19:30:00",
  horaCierre: "23:59:00",
  intervaloMinutosPedidos: 15,
  maxPedidosPorIntervalo: 10,
  horaAperturaReservas: "20:00:00",
  horaCierreReservas: "23:00:00",
  intervaloMinutosReservas: 30,
  maxReservasPorIntervalo: 6,
  minutosAnticipacionCancelacion: 60,
  duracionReservaMinutos: 120,
  resumenDiarioActivo: true,
  resumenSemanalActivo: true,
  permiteDelivery: true,
  permiteTakeAway: true,
  permiteReservas: true,
  impresionActiva: false,
  botActivo: true,
  urlWebhookImpresora: "",
  urlWebhookNotificaciones: "",
  urlWebhookAsignacionDelivery: "",
  waPhoneId: "123456789012345",
  fbPageId: "",
  waConfigurado: true,
  igConfigurado: false,
  fbConfigurado: false,
};

const INGREDIENTES = [
  { id: 1, nombre: "Pan de papa", stockActual: 0, stockMinimo: 10, unidadMedida: "UNIDAD", disponible: false, localId: 3 },
  { id: 2, nombre: "Cheddar", stockActual: 12, stockMinimo: 5, unidadMedida: "FETA", disponible: true, localId: 3 },
  { id: 3, nombre: "Medallón 120 g", stockActual: 40, stockMinimo: 10, unidadMedida: "UNIDAD", disponible: true, localId: 3 },
];

const CATEGORIAS = [
  { id: 1, nombre: "Hamburguesas", descripcion: "Las de siempre", orden: 1, activa: true, localId: 3 },
  { id: 2, nombre: "Bebidas", descripcion: "", orden: 2, activa: true, localId: 3 },
];

const EXTRAS = [
  { id: 1, nombre: "Panceta", precioAdicional: 450, disponible: true, localId: 3 },
  { id: 2, nombre: "Huevo", precioAdicional: 200, disponible: true, localId: 3 },
];

const PRODUCTOS = [
  {
    id: 1,
    nombre: "Clásica",
    descripcion: "Medallón, cheddar y pan de papa",
    precio: 6500,
    categoria: "Hamburguesas",
    categoriaId: 1,
    disponible: true,
    destacado: true,
    ingredientes: [],
    recetas: [],
    localId: 3,
  },
];

const MESAS = [
  { id: 1, numero: 1, capacidad: 2, disponible: true, localId: 3 },
  { id: 2, numero: 2, capacidad: 4, disponible: true, localId: 3 },
  { id: 3, numero: 3, capacidad: 6, disponible: false, localId: 3 },
];

function reservasDemo() {
  return [
    {
      id: 1,
      cliente: { nombre: "Marge Bouvier", telefono: "+5491144440000" },
      horaReserva: hoyA(21, 0),
      horaFin: hoyA(21, 30),
      numeroPersonas: 4,
      mesas: [{ id: 2, numero: 2, capacidad: 4, disponible: true }],
      estado: "CONFIRMADA",
    },
  ];
}

function reporteDashboard(totalVentas: number) {
  return {
    totalPedidos: 42,
    totalVentas,
    promedioTicket: Math.round(totalVentas / 42),
    pedidosCancelados: 3,
    periodo: `${hoy()} a ${hoy()}`,
    local: "Dio Gourmet Recoleta",
  };
}

function ventasDemo() {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const fecha = d.toISOString().slice(0, 10);
    return { fecha, periodo: fecha, cantidadPedidos: 5 + i, totalVentas: 30000 + i * 4000, promedioTicket: 6000 };
  });
}

const LOCALES = [
  { id: 1, nombre: "Burger Express Centro", direccion: "Av. Corrientes 1234", telefono: "+5491112345678", planSuscripcion: "BASICO", planActivo: true },
  { id: 2, nombre: "Dio Burger & Pizza Palermo", direccion: "Av. Santa Fe 4567", telefono: "+5491187654321", planSuscripcion: "ESTANDAR", planActivo: true },
  { id: 3, nombre: "Dio Gourmet Recoleta", direccion: "Av. Alvear 1234", telefono: TEL_DEMO, planSuscripcion: "PREMIUM", planActivo: true },
];

const USUARIOS = [
  { id: 1, username: "superadmin", rol: "ROLE_SUPERADMIN", activo: true },
  { id: 2, username: "admin_recoleta", rol: "ROLE_ADMIN", localId: 3, localNombre: "Dio Gourmet Recoleta", telefonoLocal: TEL_DEMO, activo: true },
  { id: 3, username: "cocina_recoleta", rol: "ROLE_COCINA", localId: 3, localNombre: "Dio Gourmet Recoleta", telefonoLocal: TEL_DEMO, activo: true },
  { id: 4, username: "mostrador_recoleta", rol: "ROLE_MOSTRADOR", localId: 3, localNombre: "Dio Gourmet Recoleta", telefonoLocal: TEL_DEMO, activo: true },
];

// ---------------------------------------------------------------------------
// Intercepción
// ---------------------------------------------------------------------------

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
};

// ── Bot (ADR-010) e inbox (ADR-013) ────────────────────────────────────────────

const VOZ_CLASICA = { nombreBot: null, tono: "AMABLE", registro: "VOS", emojis: "POCOS", largoRespuesta: "CORTO", estiloCierre: "NINGUNO" };

const BOT_PLANTILLAS = [
  { id: "CLASICA", nombre: "Clásica", descripcion: "Cordial y breve, tuteando con vos.", voz: VOZ_CLASICA },
  { id: "AGIL", nombre: "Ágil", descripcion: "Al grano.", voz: { ...VOZ_CLASICA, tono: "DIRECTO", emojis: "NINGUNO", largoRespuesta: "MUY_CORTO", estiloCierre: "PREGUNTA" } },
];

const BOT_PERSONALIZACION = {
  plantilla: "CLASICA",
  voz: { ...VOZ_CLASICA, nombreBot: "Tomi" },
  mensajes: { saludo: "¡Hola! Bienvenido", fueraDeHorario: null },
  negocio: {
    zonasEnvio: ["Palermo"],
    costoEnvio: 1500,
    mediosPago: ["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO", "QR"],
    notas: null,
    promosDestacadas: [],
  },
};

/** ISO local sin zona, como `LocalDateTime` del backend. */
function haceMinutos(min: number): string {
  const d = new Date(Date.now() - min * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const INBOX_CONVERSACIONES = [
  {
    id: 1, canal: "WHATSAPP", clienteId: "5491100001111", clienteNombre: "Ana Pérez", estado: "BOT",
    tomadaPorId: null, tomadaPor: null, tomadaEn: null,
    ultimoMensaje: "¿Tienen sin TACC?", ultimoMensajeAutor: "CLIENTE", ultimoMensajeEn: haceMinutos(2), noLeidos: 2,
  },
  {
    id: 2, canal: "INSTAGRAM_COMMENT", clienteId: "ig-778", clienteNombre: "lu.martinez", estado: "HUMANO",
    tomadaPorId: 99, tomadaPor: "otro_admin", tomadaEn: haceMinutos(30),
    ultimoMensaje: "Te escribo por privado", ultimoMensajeAutor: "HUMANO", ultimoMensajeEn: haceMinutos(25), noLeidos: 0,
  },
];

function inboxMensajesDemo(conversacionId: number) {
  return [
    { id: conversacionId * 10 + 1, conversacionId, direccion: "ENTRANTE", autor: "CLIENTE", texto: "Hola, ¿están abiertos?", usuario: null, creadoEn: haceMinutos(5) },
    { id: conversacionId * 10 + 2, conversacionId, direccion: "SALIENTE", autor: "BOT", texto: "¡Hola! Sí, hasta las 23.", usuario: null, creadoEn: haceMinutos(4) },
  ];
}

export const responderJson =(route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: CORS, contentType: "application/json", body: JSON.stringify(body) });

/** Patrón de las URLs del backend (API REST y SockJS). */
export const PATRON_BACKEND = new RegExp(`${API_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(api|ws)`);

/** Devolvelo desde `rutas` si ya respondiste vos con `route.fulfill` (ej. para forzar un 409). */
export const MANEJADA = Symbol("ruta-manejada");

/**
 * Ruta puntual de un spec: lo que devuelve se responde como JSON 200; `undefined` deja seguir a
 * las respuestas por defecto y `MANEJADA` indica que el spec ya respondió.
 */
export type RutaSimulada = (req: { path: string; metodo: string; url: URL; route: Route }) => unknown | Promise<unknown>;

export interface OpcionesApi {
  plan?: PlanSimulado;
  pedidos?: ReturnType<typeof pedidosDemo>;
  /** Se evalúa antes que los datos por defecto. Si devuelve algo distinto de `undefined`, se responde eso. */
  rutas?: RutaSimulada;
}

/** Datos por defecto de cada endpoint que usan las pantallas. `undefined` = sin mock específico. */
function respuestaPorDefecto(path: string, metodo: string, plan: PlanSimulado, pedidos: unknown[]): unknown {
  if (metodo !== "GET") {
    if (path === "/local/mi-local/configuracion") return CONFIGURACION;
    if (path === "/auth/recuperar" || path === "/auth/restablecer") return { message: "ok" };
    return {};
  }
  switch (path) {
    case "/local/mi-local":
      return miLocal(plan);
    case "/local/mi-local/configuracion":
      return CONFIGURACION;
    case "/local/estadisticas/dia":
      return { totalPedidos: 6, totalReservas: 1, ingresosPedidos: 50000, ingresosReservas: 12000, ingresosTotal: 62000 };
    case "/local/pedidos":
    case "/local/pedidos/rango":
    case "/cocina/pedidos":
    case "/cocina/pedidos/historial":
      return pedidos;
    case "/local/reservas":
    case "/local/reservas/rango":
      return reservasDemo();
    case "/admin/ingredientes":
      return INGREDIENTES;
    case "/admin/categorias":
      return CATEGORIAS;
    case "/admin/extras":
      return EXTRAS;
    case "/admin/productos":
      return PRODUCTOS;
    case "/admin/mesas":
      return MESAS;
    case "/reportes/dashboard":
      return reporteDashboard(250000);
    case "/reportes/ventas/diarias":
    case "/reportes/ventas/semanales":
    case "/reportes/ventas/mensuales":
      return ventasDemo();
    case "/reportes/productos/top":
      return [
        { producto: "Clásica", cantidadVendida: 30, totalVentas: 195000 },
        { producto: "Doble cheddar", cantidadVendida: 12, totalVentas: 96000 },
      ];
    case "/reportes/ventas/comparacion":
      return {
        periodo1: reporteDashboard(250000),
        periodo2: reporteDashboard(200000),
        crecimientoVentas: "25.00%",
        diferenciaAbsoluta: 50000,
      };
    case "/superadmin/locales":
      return LOCALES;
    case "/superadmin/usuarios":
      return USUARIOS;
    case "/local/mi-local/bot":
      return BOT_PERSONALIZACION;
    case "/local/mi-local/bot/plantillas":
      return BOT_PLANTILLAS;
    case "/local/inbox":
      return { contenido: INBOX_CONVERSACIONES, pagina: 0, tamanio: 30, totalElementos: INBOX_CONVERSACIONES.length, totalPaginas: 1 };
  }
  const inboxMensajes = path.match(/^\/local\/inbox\/(\d+)\/mensajes$/);
  if (inboxMensajes) return { mensajes: inboxMensajesDemo(Number(inboxMensajes[1])), hayAnteriores: false };
  const inboxConversacion = path.match(/^\/local\/inbox\/(\d+)$/);
  if (inboxConversacion) return INBOX_CONVERSACIONES.find((c) => c.id === Number(inboxConversacion[1])) ?? {};
  const productoExtras = path.match(/^\/admin\/productos\/\d+\/extras$/);
  if (productoExtras) return EXTRAS;
  const pedido = path.match(/^\/(?:local|cocina)\/pedidos\/(\d+)$/);
  if (pedido) return (pedidos as Array<{ id: number }>).find((p) => p.id === Number(pedido[1])) ?? {};
  return undefined;
}

/** Intercepta el backend con datos demo. El WebSocket se corta: las pantallas caen a polling. */
export async function simularApi(page: Page, opciones: OpcionesApi = {}) {
  const plan = opciones.plan ?? "PREMIUM";
  const pedidos = opciones.pedidos ?? pedidosDemo();

  await page.route(PATRON_BACKEND, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const metodo = route.request().method();
    if (metodo === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (path.startsWith("/ws")) return route.abort();

    if (opciones.rutas) {
      const propia = await opciones.rutas({ path, metodo, url, route });
      if (propia === MANEJADA) return;
      if (propia !== undefined) return responderJson(route, propia);
    }
    // Como el backend (ADR-015): las reservas del panel exigen SISTEMA_RESERVAS → 402.
    if (path.startsWith("/local/reserva") && !FEATURES[plan].includes("SISTEMA_RESERVAS")) {
      return responderJson(route, { status: 402, message: "Tu plan no incluye reservas" }, 402);
    }
    const porDefecto = respuestaPorDefecto(path, metodo, plan, pedidos);
    return responderJson(route, porDefecto ?? []);
  });
}
