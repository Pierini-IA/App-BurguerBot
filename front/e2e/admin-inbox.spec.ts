import { test, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fakeJwt } from "./jwt";

/**
 * Inbox de conversaciones (ADR-013) con la API simulada: no necesita el backend.
 * Cubre listado (canal, estado, no leídos), filtros, detalle con burbujas por autor, tomar →
 * responder → devolver, conversación atendida por otra persona, plan sin bot (402), navegación móvil
 * lista → detalle y axe en claro y oscuro. El WebSocket se aborta: los cambios llegan por REST.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const TEL = "+5491187654321";
const YO = "admin_e2e";

type Estado = "BOT" | "HUMANO";
type Canal = "WHATSAPP" | "INSTAGRAM_COMMENT" | "FACEBOOK_COMMENT";
type Autor = "CLIENTE" | "BOT" | "HUMANO";

interface Conversacion {
  id: number;
  canal: Canal;
  clienteId: string;
  clienteNombre: string | null;
  estado: Estado;
  tomadaPorId: number | null;
  tomadaPor: string | null;
  tomadaEn: string | null;
  ultimoMensaje: string | null;
  ultimoMensajeAutor: Autor | null;
  ultimoMensajeEn: string;
  noLeidos: number;
}

interface Mensaje {
  id: number;
  conversacionId: number;
  direccion: "ENTRANTE" | "SALIENTE";
  autor: Autor;
  texto: string;
  usuario: string | null;
  creadoEn: string;
}

/** ISO local sin zona, como `LocalDateTime` del backend. */
function haceMin(min: number): string {
  const d = new Date(Date.now() - min * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function escenarioBase() {
  const conversaciones: Conversacion[] = [
    {
      id: 1,
      canal: "WHATSAPP",
      clienteId: "5491100001111",
      clienteNombre: "Ana Pérez",
      estado: "BOT",
      tomadaPorId: null,
      tomadaPor: null,
      tomadaEn: null,
      ultimoMensaje: "¿Tienen sin TACC?",
      ultimoMensajeAutor: "CLIENTE",
      ultimoMensajeEn: haceMin(2),
      noLeidos: 2,
    },
    {
      id: 2,
      canal: "INSTAGRAM_COMMENT",
      clienteId: "ig-778",
      clienteNombre: "lu.martinez",
      estado: "HUMANO",
      tomadaPorId: 99,
      tomadaPor: "otro_admin",
      tomadaEn: haceMin(30),
      ultimoMensaje: "Te escribo por privado",
      ultimoMensajeAutor: "HUMANO",
      ultimoMensajeEn: haceMin(25),
      noLeidos: 0,
    },
    {
      id: 3,
      canal: "FACEBOOK_COMMENT",
      clienteId: "17841400001234",
      clienteNombre: null,
      estado: "BOT",
      tomadaPorId: null,
      tomadaPor: null,
      tomadaEn: null,
      ultimoMensaje: "¡Gracias por tu comentario!",
      ultimoMensajeAutor: "BOT",
      ultimoMensajeEn: haceMin(60 * 26),
      noLeidos: 0,
    },
  ];
  const mensajes: Record<number, Mensaje[]> = {
    1: [
      { id: 11, conversacionId: 1, direccion: "ENTRANTE", autor: "CLIENTE", texto: "Hola, ¿están abiertos?", usuario: null, creadoEn: haceMin(5) },
      { id: 12, conversacionId: 1, direccion: "SALIENTE", autor: "BOT", texto: "¡Hola Ana! Sí, hasta las 23.", usuario: null, creadoEn: haceMin(4) },
      { id: 13, conversacionId: 1, direccion: "ENTRANTE", autor: "CLIENTE", texto: "¿Tienen sin TACC?", usuario: null, creadoEn: haceMin(2) },
    ],
    2: [
      { id: 21, conversacionId: 2, direccion: "ENTRANTE", autor: "CLIENTE", texto: "¿Precio de la doble?", usuario: null, creadoEn: haceMin(40) },
      { id: 22, conversacionId: 2, direccion: "SALIENTE", autor: "HUMANO", texto: "Te escribo por privado", usuario: "otro_admin", creadoEn: haceMin(25) },
    ],
    3: [
      { id: 31, conversacionId: 3, direccion: "ENTRANTE", autor: "CLIENTE", texto: "¡Qué buena pinta!", usuario: null, creadoEn: haceMin(60 * 26 + 1) },
      { id: 32, conversacionId: 3, direccion: "SALIENTE", autor: "BOT", texto: "¡Gracias por tu comentario!", usuario: null, creadoEn: haceMin(60 * 26) },
    ],
  };
  return { conversaciones, mensajes, sinPlan: false, llamadas: [] as string[] };
}

type Escenario = ReturnType<typeof escenarioBase>;

async function prepararSesion(page: Page) {
  const token = fakeJwt("ROLE_ADMIN");
  await page
    .context()
    .addCookies([{ name: "platto_session", value: token, url: test.info().project.use.baseURL ?? "http://localhost:3000" }]);
  await page.addInitScript(
    ({ token, tel, yo }) => {
      localStorage.setItem("dio_burger_token", token);
      localStorage.setItem(
        "auth-storage",
        JSON.stringify({
          state: { token, user: { username: yo, rol: "ROLE_ADMIN", telefonoLocal: tel }, isAuthenticated: true },
          version: 0,
        })
      );
    },
    { token, tel: TEL, yo: YO }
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
  let siguienteId = 100;

  await page.route(/localhost:8080\/(api|ws)/, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const metodo = route.request().method();
    if (metodo === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (path.startsWith("/ws")) return route.abort();

    if (path === "/local/mi-local") {
      return json(route, {
        localId: 1,
        nombre: "Platto Test",
        direccion: "Calle 1",
        telefono: TEL,
        planSuscripcion: esc.sinPlan ? "BASICO" : "ESTANDAR",
        planNombre: esc.sinPlan ? "Básico" : "Estándar",
        planActivo: true,
        features: esc.sinPlan ? [] : ["BOT_WHATSAPP", "SISTEMA_RESERVAS"],
      });
    }

    if (path.startsWith("/local/inbox")) {
      esc.llamadas.push(`${metodo} ${path}`);
      if (esc.sinPlan) {
        return json(route, { status: 402, message: "Tu plan no incluye Bot de WhatsApp" }, 402);
      }
    }

    if (path === "/local/inbox" && metodo === "GET") {
      const estado = url.searchParams.get("estado");
      const canal = url.searchParams.get("canal");
      const q = url.searchParams.get("q")?.toLowerCase();
      const contenido = esc.conversaciones.filter(
        (c) =>
          (!estado || c.estado === estado) &&
          (!canal || c.canal === canal) &&
          (!q || [c.clienteNombre, c.clienteId, c.ultimoMensaje].some((v) => v?.toLowerCase().includes(q)))
      );
      return json(route, { contenido, pagina: 0, tamanio: 30, totalElementos: contenido.length, totalPaginas: 1 });
    }

    const accion = path.match(/^\/local\/inbox\/(\d+)(?:\/(mensajes|leer|tomar|devolver|responder))?$/);
    if (accion) {
      const id = Number(accion[1]);
      const c = esc.conversaciones.find((x) => x.id === id);
      if (!c) return json(route, { status: 404, message: "Conversación no encontrada" }, 404);
      switch (accion[2]) {
        case undefined:
          return json(route, c);
        case "mensajes":
          return json(route, { mensajes: esc.mensajes[id] ?? [], hayAnteriores: false });
        case "leer":
          c.noLeidos = 0;
          return json(route, c);
        case "tomar":
          if (c.estado === "HUMANO" && c.tomadaPor !== YO) {
            return json(route, { status: 409, message: `La conversación ya la está atendiendo ${c.tomadaPor}` }, 409);
          }
          Object.assign(c, { estado: "HUMANO", tomadaPor: YO, tomadaPorId: 1, tomadaEn: haceMin(0) });
          return json(route, c);
        case "devolver":
          Object.assign(c, { estado: "BOT", tomadaPor: null, tomadaPorId: null, tomadaEn: null });
          return json(route, c);
        case "responder": {
          if (c.estado !== "HUMANO" || c.tomadaPor !== YO) {
            return json(route, { status: 409, message: "Tomá la conversación antes de responder" }, 409);
          }
          const { texto } = route.request().postDataJSON() as { texto: string };
          const m: Mensaje = {
            id: siguienteId++,
            conversacionId: id,
            direccion: "SALIENTE",
            autor: "HUMANO",
            texto,
            usuario: YO,
            creadoEn: haceMin(0),
          };
          (esc.mensajes[id] ??= []).push(m);
          Object.assign(c, { ultimoMensaje: texto, ultimoMensajeAutor: "HUMANO", ultimoMensajeEn: m.creadoEn, noLeidos: 0 });
          return json(route, m, 201);
        }
      }
    }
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

function lista(page: Page) {
  return page.getByRole("list", { name: "Conversaciones" });
}

test.describe("Admin — Inbox (API simulada)", () => {
  test("listado con canal, estado, no leídos y hora relativa", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, escenarioBase());
    await page.goto("/admin/inbox");

    await expect(page.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible({ timeout: 20_000 });
    const items = lista(page).getByTestId("conversacion-item");
    await expect(items).toHaveCount(3);

    const ana = items.filter({ hasText: "Ana Pérez" });
    await expect(ana).toContainText("WhatsApp");
    await expect(ana).toContainText("Responde el bot");
    await expect(ana).toContainText(/hace \d+ min/);
    await expect(ana.getByTestId("no-leidos")).toContainText("2");

    const lu = items.filter({ hasText: "lu.martinez" });
    await expect(lu).toContainText("Instagram");
    await expect(lu).toContainText("Atendida por otro_admin");

    // Sin nombre: "Cliente de Facebook ···1234" (no el id largo de Meta); más de un día → "ayer"
    const fb = items.filter({ hasText: "Cliente de Facebook ···1234" });
    await expect(fb).not.toContainText("17841400001234");
    await expect(fb).toContainText("Facebook");
    await expect(fb).toContainText("ayer");
    await expect(fb).toContainText("Bot: ¡Gracias por tu comentario!");

    // La entrada del menú aparece con BOT_WHATSAPP
    await expect(page.getByRole("link", { name: "Inbox" }).first()).toBeVisible();
  });

  test("filtros por estado, canal y búsqueda", async ({ page }) => {
    await prepararSesion(page);
    await mockApi(page, escenarioBase());
    await page.goto("/admin/inbox");
    const items = lista(page).getByTestId("conversacion-item");
    await expect(items).toHaveCount(3, { timeout: 20_000 });

    const estado = page.getByRole("group", { name: "Filtrar por estado" });
    await estado.getByRole("button", { name: "Atendidas" }).click();
    await expect(estado.getByRole("button", { name: "Atendidas" })).toHaveAttribute("aria-pressed", "true");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("lu.martinez");
    await estado.getByRole("button", { name: "Todas" }).click();

    await page.getByLabel("Canal").selectOption("FACEBOOK_COMMENT");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("Cliente de Facebook ···1234");
    await page.getByLabel("Canal").selectOption("TODOS");

    await page.getByLabel("Buscar conversaciones").fill("tacc");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("Ana Pérez");

    await page.getByLabel("Buscar conversaciones").fill("nadie-con-esto");
    await expect(page.getByTestId("inbox-vacio")).toContainText("Nada con esos filtros");
  });

  test("tomar → responder → devolver al bot", async ({ page }) => {
    const esc = escenarioBase();
    await prepararSesion(page);
    await mockApi(page, esc);
    await page.goto("/admin/inbox");

    await lista(page).getByTestId("conversacion-item").filter({ hasText: "Ana Pérez" }).click();
    const detalle = page.getByTestId("inbox-detalle");
    await expect(detalle.getByRole("heading", { name: "Ana Pérez" })).toBeVisible();

    // Burbujas por autor
    const historial = detalle.getByRole("log", { name: "Mensajes con Ana Pérez" });
    await expect(historial.getByTestId("mensaje")).toHaveCount(3);
    await expect(historial.locator('[data-autor="BOT"]')).toContainText("¡Hola Ana! Sí, hasta las 23.");
    await expect(historial.locator('[data-autor="CLIENTE"]').first()).toContainText("Hola, ¿están abiertos?");

    // Al abrirla se marca como leída
    await expect(lista(page).getByTestId("conversacion-item").filter({ hasText: "Ana Pérez" }).getByTestId("no-leidos")).toHaveCount(0);
    expect(esc.llamadas).toContain("POST /local/inbox/1/leer");

    // Sin tomarla, la caja de respuesta está deshabilitada
    const caja = page.getByLabel("Respuesta", { exact: true });
    await expect(caja).toBeDisabled();
    await expect(page.getByText("Tomá la conversación para escribirle vos al cliente.")).toBeVisible();

    await detalle.getByRole("button", { name: "Tomar conversación" }).click();
    await expect(page.getByText("Tomaste la conversación.")).toBeVisible();
    await expect(detalle.getByTestId("estado-badge")).toHaveText(/Atendida por vos/);
    await expect(caja).toBeEnabled();
    await expect(caja).toBeFocused();

    await caja.fill("Sí, tenemos pan sin TACC 🙌");
    await page.keyboard.press("Enter");
    await expect(historial.locator('[data-autor="HUMANO"]')).toContainText("Sí, tenemos pan sin TACC 🙌");
    await expect(historial.locator('[data-autor="HUMANO"]')).toContainText("Vos");
    await expect(caja).toHaveValue("");
    await expect(lista(page).getByTestId("conversacion-item").first()).toContainText("Vos: Sí, tenemos pan sin TACC");

    await detalle.getByRole("button", { name: "Devolver al bot" }).click();
    await expect(page.getByText("La conversación volvió al bot.")).toBeVisible();
    await expect(caja).toBeDisabled();
    await expect(detalle.getByRole("button", { name: "Tomar conversación" })).toBeVisible();
  });

  test("conversación atendida por otra persona: caja bloqueada y autor visible", async ({ page }) => {
    const esc = escenarioBase();
    await prepararSesion(page);
    await mockApi(page, esc);
    await page.goto("/admin/inbox");

    await lista(page).getByTestId("conversacion-item").filter({ hasText: "lu.martinez" }).click();
    const detalle = page.getByTestId("inbox-detalle");
    await expect(detalle.getByTestId("estado-badge")).toHaveText(/Atendida por otro_admin/);
    await expect(page.getByLabel("Respuesta", { exact: true })).toBeDisabled();
    await expect(page.getByText("La está atendiendo otro_admin.", { exact: false })).toBeVisible();
    // La respuesta a mano de otro admin se ve con su nombre
    await expect(detalle.locator('[data-autor="HUMANO"]')).toContainText("otro_admin");
  });

  test("plan sin bot → aviso y sin listado", async ({ page }) => {
    const esc = escenarioBase();
    esc.sinPlan = true;
    await prepararSesion(page);
    await mockApi(page, esc);
    await page.goto("/admin/inbox");

    await expect(page.getByTestId("inbox-sin-plan")).toContainText("Tu plan no incluye el bot", { timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Inbox" })).toHaveCount(0);
  });

  test("móvil: lista → detalle → volver, con el foco en su lugar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepararSesion(page);
    await mockApi(page, escenarioBase());
    await page.goto("/admin/inbox");

    const ana = lista(page).getByTestId("conversacion-item").filter({ hasText: "Ana Pérez" });
    await expect(ana).toBeVisible({ timeout: 20_000 });
    await ana.click();

    const titulo = page.getByRole("heading", { name: "Ana Pérez", level: 2 });
    await expect(titulo).toBeVisible();
    await expect(titulo).toBeFocused();
    await expect(lista(page)).toBeHidden();

    await page.getByRole("button", { name: "Volver a conversaciones" }).click();
    await expect(lista(page)).toBeVisible();
    await expect(ana).toBeFocused();
  });

});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accesibilidad AA inbox — modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test("lista y conversación abierta sin violaciones de axe", async ({ page }) => {
      await prepararSesion(page);
      await mockApi(page, escenarioBase());
      await page.goto("/admin/inbox");
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await expect(lista(page).getByTestId("conversacion-item")).toHaveCount(3, { timeout: 20_000 });
      await lista(page).getByTestId("conversacion-item").filter({ hasText: "Ana Pérez" }).click();
      await expect(page.getByRole("log", { name: "Mensajes con Ana Pérez" }).getByTestId("mensaje")).toHaveCount(3);
      await auditar(page);
    });
  });
}
