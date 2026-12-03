import { test, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fakeJwt } from "./jwt";

/**
 * Admin → Bot (L10, ADR-010) con la API simulada: no necesita el backend ni OpenAI.
 * Cubre carga, plantillas (directa y con confirmación), validación del front y del backend
 * (400 con `validationErrors`), guardado, simulación con acción simulada, 402 como upsell,
 * interruptor «Bot activo» y axe en claro y oscuro.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const TEL = "+5491198765432";

const VOZ_CLASICA = { tono: "AMABLE", registro: "VOS", emojis: "POCOS", largoRespuesta: "CORTO", estiloCierre: "NINGUNO" };

const PLANTILLAS = [
  { id: "CLASICA", nombre: "Clásica", descripcion: "Cordial y breve, tuteando con vos.", voz: { nombreBot: null, ...VOZ_CLASICA } },
  {
    id: "CANCHERA",
    nombre: "Canchera",
    descripcion: "Relajada y con onda.",
    voz: { nombreBot: null, tono: "CANCHERO", registro: "VOS", emojis: "MUCHOS", largoRespuesta: "CORTO", estiloCierre: "INVITACION" },
  },
  {
    id: "PREMIUM",
    nombre: "Premium",
    descripcion: "Elegante, de usted.",
    voz: { nombreBot: null, tono: "ELEGANTE", registro: "USTED", emojis: "NINGUNO", largoRespuesta: "DETALLADO", estiloCierre: "AGRADECIMIENTO" },
  },
  {
    id: "AGIL",
    nombre: "Ágil",
    descripcion: "Al grano.",
    voz: { nombreBot: null, tono: "DIRECTO", registro: "VOS", emojis: "NINGUNO", largoRespuesta: "MUY_CORTO", estiloCierre: "PREGUNTA" },
  },
];

function personalizacionBase() {
  return {
    plantilla: "CLASICA",
    voz: { nombreBot: "Tomi", ...VOZ_CLASICA },
    mensajes: { saludo: "¡Hola! Bienvenido", fueraDeHorario: null },
    negocio: {
      zonasEnvio: ["Palermo"],
      costoEnvio: 1500,
      mediosPago: ["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO", "QR"],
      notas: null as string | null,
      promosDestacadas: [] as string[],
    },
  };
}

type Body = Record<string, unknown>;

interface Escenario {
  features?: string[];
  personalizacion?: ReturnType<typeof personalizacionBase>;
  /** Status forzado para la simulación (ej. 402). */
  statusSimulacion?: number;
  botActivo?: boolean;
  /** Bodies recibidos, para afirmar sobre lo que mandó el front. */
  puts: Body[];
  simulaciones: Body[];
  configs: Body[];
}

function escenario(extra: Partial<Escenario> = {}): Escenario {
  return { puts: [], simulaciones: [], configs: [], ...extra };
}

async function prepararSesion(page: Page) {
  const token = fakeJwt("ROLE_ADMIN");
  await page
    .context()
    .addCookies([{ name: "platto_session", value: token, url: test.info().project.use.baseURL ?? "http://localhost:3000" }]);
  await page.addInitScript(
    ({ token, tel }) => {
      localStorage.setItem("dio_burger_token", token);
      localStorage.setItem(
        "auth-storage",
        JSON.stringify({
          state: { token, user: { username: "admin_e2e", rol: "ROLE_ADMIN", telefonoLocal: tel }, isAuthenticated: true },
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

  let guardada = esc.personalizacion ?? personalizacionBase();
  let botActivo = esc.botActivo ?? true;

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
        features: esc.features ?? ["SISTEMA_RESERVAS", "REPORTES_AVANZADOS", "BOT_WHATSAPP"],
      });
    }

    if (path === "/local/mi-local/configuracion") {
      if (metodo === "PUT") {
        const body = route.request().postDataJSON() as Body;
        esc.configs.push(body);
        if (typeof body.botActivo === "boolean") botActivo = body.botActivo;
      }
      return json(route, { botActivo, permiteDelivery: true });
    }

    if (path === "/local/mi-local/bot/plantillas") return json(route, PLANTILLAS);

    if (path === "/local/mi-local/bot") {
      if (metodo === "PUT") {
        const body = route.request().postDataJSON() as ReturnType<typeof personalizacionBase>;
        esc.puts.push(body as unknown as Body);
        // el backend valida con @Size: forzamos un 400 con una marca en las notas
        if (body.negocio?.notas?.includes("FORZAR400")) {
          return json(
            route,
            {
              status: 400,
              error: "Validation Error",
              message: "Datos inválidos",
              validationErrors: { "negocio.notas": "Las notas no pueden mencionar eso", "negocio.zonasEnvio[0]": "Zona no válida" },
            },
            400
          );
        }
        guardada = body;
        return json(route, guardada);
      }
      return json(route, guardada);
    }

    if (path === "/local/mi-local/bot/simulacion" && metodo === "POST") {
      const body = route.request().postDataJSON() as { mensajes: { rol: string; texto: string }[] };
      esc.simulaciones.push(body as unknown as Body);
      if (esc.statusSimulacion) {
        return json(route, { status: esc.statusSimulacion, message: "El plan no incluye BOT_WHATSAPP" }, esc.statusSimulacion);
      }
      await new Promise((r) => setTimeout(r, 400)); // para ver el «escribiendo»
      const turno = body.mensajes.filter((m) => m.rol === "CLIENTE").length;
      const acciones =
        turno === 1
          ? [
              { tool: "consultar_disponibilidad", argumentos: {}, resultado: { abierto: true }, simulada: false },
              {
                tool: "crear_pedido",
                argumentos: { modalidad: "DELIVERY", medio_pago: "EFECTIVO" },
                resultado: { pedidoId: 91234, estado: "PENDIENTE", total: 9300, modalidad: "DELIVERY", costoEnvio: 1500 },
                simulada: true,
              },
            ]
          : [];
      return json(route, {
        respuesta: turno === 1 ? "¡Listo! Te armo el pedido por $9.300 más el envío." : `Respuesta ${turno}`,
        acciones,
        mensajesUsados: body.mensajes.length,
        limiteMensajes: 15,
      });
    }

    if (path.startsWith("/ws")) return route.abort();
    return json(route, []);
  });
}

async function auditar(page: Page) {
  const resultado = await new AxeBuilder({ page }).include("main").withTags(WCAG_AA).analyze();
  const resumen = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`
  );
  expect(resumen, `violaciones de axe:\n${resumen.join("\n")}`).toEqual([]);
}

async function abrir(page: Page, esc: Escenario) {
  await prepararSesion(page);
  await mockApi(page, esc);
  await page.goto("/admin/bot");
  await expect(page.getByRole("heading", { level: 1, name: "Bot" })).toBeVisible({ timeout: 20_000 });
  // sin BOT_WHATSAPP la página queda bloqueada con el upsell y no hay editor (ADR-015)
  if (esc.features && !esc.features.includes("BOT_WHATSAPP")) return;
  await expect(page.getByLabel(/Nombre del bot/)).toHaveValue("Tomi", { timeout: 10_000 });
}

test.describe("Admin — Bot (API simulada)", () => {
  test("carga: datos guardados, plantilla en uso, interruptor y subtab «Bot» en la navegación", async ({ page }) => {
    const esc = escenario();
    await abrir(page, esc);

    // navegación horizontal: "Bot" es un subtab de la sección "Negocio"
    await expect(
      page.getByRole("navigation", { name: "Pantallas de Negocio" }).getByRole("link", { name: "Bot", exact: true })
    ).toBeVisible();
    await expect(page.getByTestId("plantilla-CLASICA")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Tono")).toHaveValue("AMABLE");
    await expect(page.getByLabel("Costo de envío (opcional)")).toHaveValue("1500");
    await expect(page.getByRole("list", { name: "Zonas de envío" })).toContainText("Palermo");
    await expect(page.getByRole("checkbox", { name: "QR" })).toBeChecked();
    await expect(page.getByTestId("estado-guardado")).toHaveText("Todo guardado.");
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();

    // interruptor «Bot activo»
    const sw = page.getByRole("switch", { name: "Bot activo" });
    await expect(sw).toBeChecked();
    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByText("Pausado: no responde")).toBeVisible();
    await expect.poll(() => esc.configs).toEqual([{ botActivo: false }]);
  });

  test("aplicar plantilla: directa y con aviso si pisa cambios", async ({ page }) => {
    await abrir(page, escenario());

    // voz sin tocar → se aplica directo
    await page.getByTestId("plantilla-CANCHERA").click();
    await expect(page.getByLabel("Tono")).toHaveValue("CANCHERO");
    await expect(page.getByLabel("Emojis")).toHaveValue("MUCHOS");
    await expect(page.getByTestId("plantilla-CANCHERA")).toHaveAttribute("aria-pressed", "true");
    // el nombre del bot no lo toca
    await expect(page.getByLabel(/Nombre del bot/)).toHaveValue("Tomi");
    await expect(page.getByTestId("estado-guardado")).toContainText("cambios sin guardar");

    // tocar la voz a mano y aplicar otra → pide confirmación
    await page.getByLabel("Largo de las respuestas").selectOption("DETALLADO");
    await page.getByTestId("plantilla-AGIL").click();
    const dialogo = page.getByRole("alertdialog");
    await expect(dialogo).toContainText("¿Aplicar la plantilla «Ágil»?");
    await dialogo.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByLabel("Largo de las respuestas")).toHaveValue("DETALLADO");

    await page.getByTestId("plantilla-AGIL").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Aplicar plantilla" }).click();
    await expect(page.getByLabel("Largo de las respuestas")).toHaveValue("MUY_CORTO");
    await expect(page.getByLabel("Tono")).toHaveValue("DIRECTO");

    // descartar vuelve a lo guardado
    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(page.getByLabel("Tono")).toHaveValue("AMABLE");
    await expect(page.getByTestId("estado-guardado")).toHaveText("Todo guardado.");
  });

  test("validación del front: límites, medios de pago y chips", async ({ page }) => {
    const esc = escenario();
    await abrir(page, esc);

    const nombre = page.getByLabel(/Nombre del bot/);
    await nombre.fill("x".repeat(41));
    await expect(page.locator("#bot-nombreBot-contador")).toContainText("41/40");

    // destildar todos los medios de pago
    for (const m of ["Efectivo", "Transferencia", "Tarjeta de débito", "Tarjeta de crédito", "QR"]) {
      await page.getByRole("checkbox", { name: m }).click();
    }
    await page.getByLabel("Costo de envío (opcional)").fill("abc");
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.locator("#bot-nombreBot-error")).toHaveText("Máximo 40 caracteres");
    await expect(nombre).toHaveAttribute("aria-invalid", "true");
    await expect(nombre).toHaveAttribute("aria-describedby", /bot-nombreBot-error/);
    await expect(page.locator("#bot-mediosPago-error")).toHaveText("Elegí al menos un medio de pago");
    await expect(page.locator("#bot-costoEnvio-error")).toContainText("monto válido");
    expect(esc.puts).toHaveLength(0);

    // chips: no deja repetidos y se quitan con su botón
    const zona = page.getByRole("textbox", { name: "Zonas de envío" });
    await zona.fill("palermo");
    await zona.press("Enter");
    await expect(page.locator("#bot-zonasEnvio-error")).toHaveText("Ya está en la lista");
    await zona.fill("Belgrano");
    await zona.press("Enter");
    await expect(page.getByRole("list", { name: "Zonas de envío" })).toContainText("Belgrano");
    await page.getByRole("button", { name: "Quitar zona «Palermo»" }).click();
    await expect(page.getByRole("list", { name: "Zonas de envío" })).not.toContainText("Palermo");
  });

  test("guardar: manda el reemplazo completo y marca los errores 400 del backend", async ({ page }) => {
    const esc = escenario();
    await abrir(page, esc);

    await page.getByLabel(/Saludo de bienvenida/).fill("¡Buenas! ¿Qué se te antoja?");
    await page.getByRole("checkbox", { name: "QR" }).click();
    await page.getByLabel("Costo de envío (opcional)").fill("");
    await page.getByTestId("plantilla-PREMIUM").click();
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.getByText("Personalización guardada")).toBeVisible();
    await expect(page.getByTestId("estado-guardado")).toHaveText("Todo guardado.");
    expect(esc.puts).toHaveLength(1);
    const put = esc.puts[0] as ReturnType<typeof personalizacionBase>;
    expect(put.plantilla).toBe("PREMIUM");
    expect(put.voz).toMatchObject({ nombreBot: "Tomi", tono: "ELEGANTE", registro: "USTED" });
    expect(put.mensajes).toEqual({ saludo: "¡Buenas! ¿Qué se te antoja?", fueraDeHorario: null });
    expect(put.negocio.costoEnvio).toBeNull();
    expect(put.negocio.mediosPago).toEqual(["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO"]);
    expect(put.negocio.zonasEnvio).toEqual(["Palermo"]);

    // 400 del backend → errores en los campos por su ruta
    await page.getByLabel(/Notas del negocio/).fill("FORZAR400");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.locator("#bot-notas-error")).toHaveText("Las notas no pueden mencionar eso");
    await expect(page.getByLabel(/Notas del negocio/)).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#bot-zonasEnvio-error")).toHaveText("Zona no válida");
    await expect(page.getByTestId("estado-guardado")).toContainText("cambios sin guardar");
  });

  test("simulación: borrador sin guardar, historial, acción simulada, contador y reiniciar", async ({ page }) => {
    const esc = escenario();
    await abrir(page, esc);

    // cambio sin guardar: el simulador lo usa igual
    await page.getByLabel(/Nombre del bot/).fill("Rocco");

    const input = page.getByLabel("Mensaje del cliente");
    await input.fill("Quiero dos dobles para delivery");
    await input.press("Enter");

    await expect(page.getByTestId("escribiendo")).toBeVisible();
    await expect(page.getByTestId("mensaje-bot")).toContainText("Te armo el pedido");
    await expect(page.getByTestId("escribiendo")).toHaveCount(0);
    const accion = page.getByTestId("accion-simulada").filter({ hasText: "Crearía un pedido" });
    await expect(accion).toContainText("Crearía un pedido por $ 9.300");
    await expect(accion).toContainText("simulado");
    await expect(accion).toContainText("envío $ 1.500");
    await expect(page.getByTestId("contador-mensajes")).toContainText("2 de 15 mensajes");
    await expect(page.getByTestId("anuncio-simulador")).toContainText("El bot respondió");
    await expect(page.getByTestId("anuncio-simulador")).toHaveAttribute("aria-live", "polite");

    const primera = esc.simulaciones[0] as { personalizacion: { voz: { nombreBot: string } }; mensajes: unknown[] };
    expect(primera.personalizacion.voz.nombreBot).toBe("Rocco");
    expect(primera.mensajes).toEqual([{ rol: "CLIENTE", texto: "Quiero dos dobles para delivery" }]);

    // segundo turno: viaja el historial completo
    await input.fill("¿Cuánto tarda?");
    await page.getByRole("button", { name: "Enviar mensaje" }).click();
    await expect(page.getByTestId("mensaje-bot").nth(1)).toHaveText("Respuesta 2");
    const segunda = esc.simulaciones[1] as { mensajes: { rol: string }[] };
    expect(segunda.mensajes.map((m) => m.rol)).toEqual(["CLIENTE", "BOT", "CLIENTE"]);
    await expect(page.getByTestId("contador-mensajes")).toContainText("4 de 15 mensajes");

    // nada se guardó
    expect(esc.puts).toHaveLength(0);

    await page.getByRole("button", { name: "Reiniciar" }).click();
    await expect(page.getByTestId("mensaje-bot")).toHaveCount(0);
    await expect(page.getByTestId("contador-mensajes")).toContainText("0 de 15 mensajes");
  });

  test("simulación con errores en el editor no llama al backend", async ({ page }) => {
    const esc = escenario();
    await abrir(page, esc);
    await page.getByLabel(/Nombre del bot/).fill("x".repeat(45));
    const input = page.getByLabel("Mensaje del cliente");
    await input.fill("Hola");
    await input.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "El editor tiene errores" })).toBeVisible();
    await expect(input).toHaveValue("Hola");
    expect(esc.simulaciones).toHaveLength(0);
  });

  test("402 en la simulación: upsell, no error", async ({ page }) => {
    const esc = escenario({ statusSimulacion: 402 });
    await abrir(page, esc);
    const input = page.getByLabel("Mensaje del cliente");
    await input.fill("Hola");
    await input.press("Enter");
    const upsell = page.getByTestId("simulador-upsell");
    await expect(upsell).toBeVisible();
    await expect(upsell).toContainText("El simulador viene con el bot de WhatsApp");
    await expect(upsell).toContainText("Premium");
    await expect(page.getByRole("alert").filter({ hasText: /No se pudo/ })).toHaveCount(0);
    // el editor sigue funcionando
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeVisible();
  });

  test("429 en la simulación: aviso de límite diario, no error", async ({ page }) => {
    const esc = escenario({ statusSimulacion: 429 });
    await abrir(page, esc);
    const input = page.getByLabel("Mensaje del cliente");
    await input.fill("Hola");
    await input.press("Enter");
    const aviso = page.getByTestId("simulador-limite-diario");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("Llegaste al límite diario de pruebas");
    await expect(page.getByRole("alert").filter({ hasText: /No se pudo/ })).toHaveCount(0);
    await expect(page.getByLabel("Mensaje del cliente")).toHaveCount(0);
  });

  test("sin la feature BOT_WHATSAPP: sin subtab «Bot» y la página bloqueada con el upsell", async ({ page }) => {
    const esc = escenario({ features: ["SISTEMA_RESERVAS"] });
    await abrir(page, esc);
    await expect(page.getByRole("link", { name: "Bot", exact: true })).toHaveCount(0);
    await expect(page.getByTestId("bot-upsell")).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
    await expect(page.getByTestId("simulador-upsell")).toHaveCount(0);
    expect(esc.simulaciones).toHaveLength(0);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Bot — accesibilidad AA en modo ${colorScheme === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme });

    test("editor, simulador con acciones, diálogo de plantilla y upsell", async ({ page }) => {
      await abrir(page, escenario());
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);

      const input = page.getByLabel("Mensaje del cliente");
      await input.fill("Quiero dos dobles");
      await input.press("Enter");
      await expect(page.getByTestId("accion-simulada").first()).toBeVisible();
      await auditar(page);

      // errores visibles
      await page.getByLabel(/Nombre del bot/).fill("x".repeat(41));
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(page.locator("#bot-nombreBot-error")).toBeVisible();
      await auditar(page);

      await page.getByLabel("Tono").selectOption("DIRECTO");
      await page.getByTestId("plantilla-PREMIUM").click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await page.waitForTimeout(300); // animación de entrada
      const dialogo = await new AxeBuilder({ page }).include("[role=alertdialog]").withTags(WCAG_AA).analyze();
      expect(dialogo.violations.map((v) => v.id)).toEqual([]);
    });

    test("upsell sin el bot en el plan", async ({ page }) => {
      await abrir(page, escenario({ features: ["SISTEMA_RESERVAS"] }));
      await expect(page.getByTestId("bot-upsell")).toBeVisible();
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      await auditar(page);
    });
  });
}
