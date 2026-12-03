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

export type RolSimulado = "ROLE_SUPERADMIN" | "ROLE_ADMIN" | "ROLE_COCINA" | "ROLE_MOSTRADOR" | "ROLE_MOZO";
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
  ROLE_MOZO: "mozo_recoleta",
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
  { id: 1, nombre: "Burger Express Centro", direccion: "Av. Corrientes 1234", telefono: "+5491112345678", planSuscripcion: "BASICO", planActivo: true, rubro: null },
  { id: 2, nombre: "Dio Burger & Pizza Palermo", direccion: "Av. Santa Fe 4567", telefono: "+5491187654321", planSuscripcion: "ESTANDAR", planActivo: true, rubro: "PIZZERIA" },
  { id: 3, nombre: "Dio Gourmet Recoleta", direccion: "Av. Alvear 1234", telefono: TEL_DEMO, planSuscripcion: "PREMIUM", planActivo: true, rubro: "HAMBURGUESERIA" },
];

// ── Estados del local (ADR-017) ────────────────────────────────────────────────

type FaseSimulada = {
  fase: string;
  nombre: string;
  color: string;
  avisoActivo: boolean;
  avisoTexto: string | null;
  salteado: boolean;
  salteable: boolean;
  avisable: boolean;
  nombreSistema: string;
  ayuda: string;
};

export type FlujoSimulado = {
  rubro: string | null;
  fases: FaseSimulada[];
  transiciones: Array<{ desde: string; hacia: string; roles: string[]; soloDelivery: boolean }>;
  paleta: string[];
  variables: string[];
};

const ROLES_COCINA = ["ROLE_SUPERADMIN", "ROLE_ADMIN", "ROLE_COCINA"];
const ROLES_MOSTRADOR = ["ROLE_SUPERADMIN", "ROLE_ADMIN", "ROLE_MOSTRADOR"];
const ROLES_GESTION = ["ROLE_SUPERADMIN", "ROLE_ADMIN"];

/** Flujo efectivo con pasos salteados, con la misma regla que `PedidoStateMachine.transiciones`. */
function transicionesSimuladas(salteados: Set<string>): FlujoSimulado["transiciones"] {
  const base = [
    ["PENDIENTE", "EN_PREPARACION", ROLES_COCINA],
    ["CONFIRMADO", "EN_PREPARACION", ROLES_COCINA],
    ["EN_PREPARACION", "LISTO", ROLES_COCINA],
    ["LISTO", "EN_CAMINO", ROLES_MOSTRADOR],
    ["LISTO", "ENTREGADO", ROLES_MOSTRADOR],
    ["EN_CAMINO", "ENTREGADO", ROLES_MOSTRADOR],
    ["PENDIENTE", "CANCELADO", ROLES_GESTION],
    ["CONFIRMADO", "CANCELADO", ROLES_GESTION],
    ["EN_PREPARACION", "CANCELADO", ROLES_GESTION],
    ["LISTO", "CANCELADO", ROLES_GESTION],
  ] as const;
  const out: FlujoSimulado["transiciones"] = [];
  const agregar = (desde: string, hacia: string, roles: readonly string[]) => {
    if (!out.some((t) => t.desde === desde && t.hacia === hacia)) {
      out.push({ desde, hacia, roles: [...roles], soloDelivery: hacia === "EN_CAMINO" });
    }
  };
  for (const [desde, hacia, roles] of base) {
    if (!salteados.has(hacia)) {
      agregar(desde, hacia, roles);
      continue;
    }
    if (hacia === "EN_CAMINO") continue;
    for (const [d2, h2, r2] of base) {
      if (d2 === hacia && h2 !== "CANCELADO" && !salteados.has(h2)) agregar(desde, h2, r2);
    }
  }
  return out;
}

const AYUDA_FASE: Record<string, string> = {
  PENDIENTE: "Entró el pedido y nadie lo empezó. No lleva aviso: el bot ya confirma el pedido al tomarlo.",
  EN_PREPARACION: "Se está preparando.",
  LISTO: "Terminado, espera el retiro o el reparto. El aviso sale solo en pedidos para retirar.",
  EN_CAMINO: "Solo delivery: el pedido salió con el repartidor.",
  ENTREGADO: "Final: el pedido se entregó.",
  CANCELADO: "Final: el pedido se anuló.",
};

/** Plantilla Clásico, con la forma de `GET /api/local/estados`. */
export function flujoClasicoSimulado(): FlujoSimulado {
  const fase = (f: string, nombre: string, nombreSistema: string, color: string, avisoActivo: boolean, avisoTexto: string | null): FaseSimulada => ({
    fase: f,
    nombre,
    color,
    avisoActivo,
    avisoTexto,
    salteado: false,
    salteable: ["EN_PREPARACION", "LISTO", "EN_CAMINO"].includes(f),
    avisable: f !== "PENDIENTE",
    nombreSistema,
    ayuda: AYUDA_FASE[f],
  });
  return {
    rubro: null,
    fases: [
      fase("PENDIENTE", "Pendiente", "Nuevo", "gris", false, null),
      fase("EN_PREPARACION", "En preparación", "En preparación", "dorado", false, "¡Hola {nombre}! Ya estamos preparando tu pedido #{numero}."),
      fase("LISTO", "Listo", "Listo", "verde", true, "¡Hola {nombre}! Tu pedido #{numero} ya está listo para retirar en {local}."),
      fase("EN_CAMINO", "En camino", "Despacho (en camino)", "violeta", true, "¡Hola {nombre}! Tu pedido #{numero} ya salió para tu casa."),
      fase("ENTREGADO", "Entregado", "Entregado", "apagado", false, "¡Gracias por tu pedido, {nombre}! Que lo disfrutes."),
      fase("CANCELADO", "Cancelado", "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado."),
    ],
    transiciones: transicionesSimuladas(new Set()),
    paleta: ["gris", "dorado", "naranja", "rojo", "rosa", "violeta", "azul", "cian", "verde", "apagado"],
    variables: ["{nombre}", "{numero}", "{local}", "{total}"],
  };
}

/** Aplica un PUT de fases sobre el flujo simulado y recalcula las transiciones. */
export function flujoConFases(flujo: FlujoSimulado, fases: Array<Partial<FaseSimulada> & { fase: string }>): FlujoSimulado {
  const nuevas = flujo.fases.map((f) => ({ ...f, ...(fases.find((x) => x.fase === f.fase) ?? {}) }));
  return { ...flujo, fases: nuevas, transiciones: transicionesSimuladas(new Set(nuevas.filter((f) => f.salteado).map((f) => f.fase))) };
}

export const CATALOGO_ESTADOS = {
  plantillas: [
    { id: "CLASICO", nombre: "Clásico", descripcion: "El flujo de siempre." },
    { id: "HELADERIA", nombre: "Heladería", descripcion: "Armando tu pote → Listo para retirar → En camino." },
    { id: "ROTISERIA", nombre: "Rotisería", descripcion: "Del pedido nuevo pasa directo a listo." },
  ],
  rubros: [
    { id: "HAMBURGUESERIA", nombre: "Hamburguesería", descripcion: "" },
    { id: "HELADERIA", nombre: "Heladería", descripcion: "" },
    { id: "OTRO", nombre: "Otro", descripcion: "" },
  ],
};

/** Respuesta simulada de `POST /local/estados/plantilla`. */
function flujoDePlantilla(plantilla: string): FlujoSimulado {
  const clasico = flujoClasicoSimulado();
  if (plantilla === "HELADERIA") {
    return {
      ...flujoConFases(clasico, [
        { fase: "PENDIENTE", nombre: "Nuevo" },
        { fase: "EN_PREPARACION", nombre: "Armando tu pote", color: "rosa", avisoActivo: true, avisoTexto: "¡{nombre}, ya estamos armando tu helado! Pedido #{numero}." },
        { fase: "LISTO", nombre: "Listo para retirar" },
      ]),
      rubro: "HELADERIA",
    };
  }
  if (plantilla === "ROTISERIA") {
    return flujoConFases(clasico, [{ fase: "EN_PREPARACION", nombre: "Armando", salteado: true }, { fase: "LISTO", nombre: "Listo para retirar" }]);
  }
  return clasico;
}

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
  /** Flujo de estados inicial del local (ADR-017). Por defecto, la plantilla Clásico. */
  flujoEstados?: FlujoSimulado;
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
    case "/local/mercado-pago": // ADR-021: sin conectar por defecto
      return { conectado: false, activo: false, tokenUltimos4: null, webhookSecretConfigurado: false };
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
    // Propinas del salón (ADR-023): dos mozos y mesas viejas sin mozo registrado.
    case "/reportes/propinas":
      return {
        desde: hoy(),
        hasta: hoy(),
        totalPropinas: 8700,
        facturado: 96000,
        mesasCobradas: 5,
        mesasConPropina: 3,
        porcentajePromedio: 10.3,
        porMozo: [
          { mozo: "mozo_recoleta", totalPropinas: 6000, facturado: 60000, mesasCobradas: 3, mesasConPropina: 2, porcentajePromedio: 10 },
          { mozo: "mozo_tarde", totalPropinas: 2700, facturado: 24000, mesasCobradas: 1, mesasConPropina: 1, porcentajePromedio: 11.3 },
          { mozo: null, totalPropinas: 0, facturado: 12000, mesasCobradas: 1, mesasConPropina: 0, porcentajePromedio: 0 },
        ],
      };
    case "/admin/personal":
      return [
        { id: 3, username: "mozo_recoleta", rol: "ROLE_MOZO", puedePin: true, tienePin: true },
        { id: 4, username: "mostrador_recoleta", rol: "ROLE_MOSTRADOR", puedePin: true, tienePin: false },
        { id: 5, username: "cocina_recoleta", rol: "ROLE_COCINA", puedePin: false, tienePin: false },
      ];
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
  // Estados del local (ADR-017): Clásico por defecto; el PUT y la plantilla lo cambian.
  let flujoEstados = opciones.flujoEstados ?? flujoClasicoSimulado();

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
    if (path === "/local/estados") {
      if (metodo === "PUT") {
        const body = route.request().postDataJSON() as { fases: Array<Partial<FaseSimulada> & { fase: string }> };
        flujoEstados = flujoConFases(flujoEstados, body.fases);
      }
      return responderJson(route, flujoEstados);
    }
    if (path === "/local/estados/plantilla" && metodo === "POST") {
      const body = route.request().postDataJSON() as { plantilla: string };
      flujoEstados = flujoDePlantilla(body.plantilla);
      return responderJson(route, flujoEstados);
    }
    if (path === "/local/estados/catalogo") return responderJson(route, CATALOGO_ESTADOS);
    // Como el backend (ADR-015): las reservas del panel exigen SISTEMA_RESERVAS → 402.
    if (path.startsWith("/local/reserva") && !FEATURES[plan].includes("SISTEMA_RESERVAS")) {
      return responderJson(route, { status: 402, message: "Tu plan no incluye reservas" }, 402);
    }
    const porDefecto = respuestaPorDefecto(path, metodo, plan, pedidos);
    return responderJson(route, porDefecto ?? []);
  });
}
