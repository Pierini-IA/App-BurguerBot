import { test, expect, type Page } from "@playwright/test";
import { MANEJADA, responderJson, sesionSimulada, simularApi } from "./api-simulada";
import { auditar, ESQUEMAS, nombreEsquema } from "./axe";
import { etiquetaMes, mesActual, sumarMeses } from "../lib/uso/mes";
import type { UsoResumen, UsoTotales } from "../types/uso";

/**
 * Admin → Uso del canal (`/admin/uso`, ADR-020) y Superadmin → Uso por local, con la API
 * simulada (proyecto `sin-backend`): KPIs, cambio de mes, estado vacío, celular y accesibilidad.
 */

const ACTUAL = mesActual();
const ANTERIOR = sumarMeses(ACTUAL, -1);

function totales(mes: string, extra: Partial<UsoTotales> = {}): UsoTotales {
  return {
    mes,
    conversaciones: 128,
    mensajesCliente: 512,
    mensajesBot: 470,
    mensajesPersona: 12,
    pedidosBot: 42,
    ventasBot: 630000,
    pedidosManuales: 60,
    ventasManuales: 800000,
    pedidosSalon: 18,
    ventasSalon: 300000,
    porcentajePedidosBot: 35,
    reservasBot: 5,
    derivaciones: 3,
    conversacionesConPersona: 4,
    ...extra,
  };
}

const CERO: Partial<UsoTotales> = {
  conversaciones: 0,
  mensajesCliente: 0,
  mensajesBot: 0,
  mensajesPersona: 0,
  pedidosBot: 0,
  ventasBot: 0,
  pedidosManuales: 0,
  ventasManuales: 0,
  pedidosSalon: 0,
  ventasSalon: 0,
  porcentajePedidosBot: null,
  reservasBot: 0,
  derivaciones: 0,
  conversacionesConPersona: 0,
};

function diasDe(mes: string, conActividad: boolean) {
  const [a, m] = mes.split("-").map(Number);
  const dias = new Date(a, m, 0).getDate();
  return Array.from({ length: dias }, (_, i) => ({
    fecha: `${mes}-${String(i + 1).padStart(2, "0")}`,
    conversaciones: conActividad ? (i * 7) % 9 : 0,
    pedidosBot: conActividad ? (i * 5) % 4 : 0,
  }));
}

function resumen(mes: string, vacio = false): UsoResumen {
  return {
    mes,
    localNombre: "Dio Gourmet Recoleta",
    telefonoLocal: "+5491198765432",
    totales: totales(mes, vacio ? CERO : {}),
    anterior: totales(sumarMeses(mes, -1), { conversaciones: 100, pedidosBot: 30, ventasBot: 450000, porcentajePedidosBot: 28.5 }),
    porCanal: vacio
      ? []
      : [
          { canal: "WHATSAPP", nombre: "WhatsApp", conversaciones: 100, mensajesCliente: 400, pedidosBot: 35 },
          { canal: "INSTAGRAM_DM", nombre: "Instagram", conversaciones: 28, mensajesCliente: 112, pedidosBot: 7 },
        ],
    diario: diasDe(mes, !vacio),
  };
}

/** Abre la pantalla; `vacios` son los meses que responden sin actividad. Devuelve los meses pedidos. */
async function abrir(page: Page, { vacios = [] as string[] } = {}) {
  const pedidos: string[] = [];
  await sesionSimulada(page, "ROLE_ADMIN");
  await simularApi(page, {
    rutas: ({ path, url }) => {
      if (path !== "/local/uso") return undefined;
      const mes = url.searchParams.get("mes") ?? ACTUAL;
      pedidos.push(mes);
      return resumen(mes, vacios.includes(mes));
    },
  });
  await page.goto("/admin/uso");
  await expect(page.getByRole("heading", { level: 1, name: "Uso del canal" })).toBeVisible({ timeout: 30_000 });
  return pedidos;
}

test.describe("Admin — Uso del canal", () => {
  test("muestra los KPIs del mes, la comparación y el desglose por canal", async ({ page }) => {
    const pedidos = await abrir(page);
    await expect(page.getByTestId("mes-elegido")).toContainText(etiquetaMes(ACTUAL));
    expect(pedidos[0]).toBe(ACTUAL);

    await expect(page.getByText("128", { exact: true })).toBeVisible();
    await expect(page.getByText("512", { exact: true })).toBeVisible();
    await expect(page.getByText("42", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("35%", { exact: true })).toBeVisible();
    await expect(page.getByText(/\+28%/).first()).toBeVisible(); // 128 contra 100 conversaciones

    await expect(page.getByTestId("canal-WHATSAPP")).toContainText("WhatsApp");
    await expect(page.getByTestId("canal-INSTAGRAM_DM")).toContainText("28");
    await expect(page.getByTestId("fila-pedidos-total")).toContainText("120");
    await expect(page.getByTestId("fila-reservas-bot")).toContainText("5");

    // La ayuda explica cómo se cuenta una conversación
    await page.getByRole("button", { name: "Cómo se cuenta una conversación" }).focus();
    await expect(page.getByRole("tooltip")).toContainText("24 horas");

    // Subtab en la navegación del panel
    await expect(page.getByRole("link", { name: "Uso del canal" }).first()).toHaveAttribute("href", "/admin/uso");
  });

  test("cambiar de mes pide el mes correcto y no deja pasar del actual", async ({ page }) => {
    const pedidos = await abrir(page);
    const siguiente = page.getByRole("button", { name: /^Mes siguiente/ });
    await expect(siguiente).toBeDisabled();

    const req = page.waitForRequest((r) => r.url().includes("/api/local/uso") && r.url().includes(`mes=${ANTERIOR}`));
    await page.getByRole("button", { name: /^Mes anterior/ }).click();
    await req;
    await expect(page.getByTestId("mes-elegido")).toContainText(etiquetaMes(ANTERIOR));
    expect(pedidos).toContain(ANTERIOR);

    await expect(siguiente).toBeEnabled();
    const vuelta = page.waitForRequest((r) => r.url().includes("/api/local/uso") && r.url().includes(`mes=${ACTUAL}`));
    await siguiente.click();
    await vuelta;
    await expect(page.getByTestId("mes-elegido")).toContainText(etiquetaMes(ACTUAL));
  });

  test("mes sin actividad: estado vacío con acceso al mes anterior", async ({ page }) => {
    await abrir(page, { vacios: [ACTUAL] });
    await expect(page.getByRole("heading", { name: `Sin actividad del canal en ${etiquetaMes(ACTUAL)}` })).toBeVisible();
    await expect(page.getByTestId("canal-WHATSAPP")).toHaveCount(0);

    const req = page.waitForRequest((r) => r.url().includes(`mes=${ANTERIOR}`));
    await page.getByRole("button", { name: `Ver ${etiquetaMes(ANTERIOR)}` }).click();
    await req;
    await expect(page.getByText("128", { exact: true })).toBeVisible();
  });

  test("error del backend: aviso con reintento", async ({ page }) => {
    let fallar = true;
    await sesionSimulada(page, "ROLE_ADMIN");
    await simularApi(page, {
      rutas: async ({ path, route }) => {
        if (path !== "/local/uso") return undefined;
        if (fallar) {
          fallar = false;
          await responderJson(route, { message: "Error interno" }, 500);
          return MANEJADA;
        }
        return resumen(ACTUAL);
      },
    });
    await page.goto("/admin/uso");
    await expect(page.getByRole("alert").filter({ hasText: "No se pudo cargar el uso del canal" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText("128", { exact: true })).toBeVisible();
  });

  test("en el celular (375 px) se lee sin scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrir(page);
    await expect(page.getByText("128", { exact: true })).toBeVisible();
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(desborde).toBeLessThanOrEqual(0);
    await expect(page.getByRole("button", { name: /^Mes anterior/ })).toBeInViewport();
  });
});

test.describe("Superadmin — Uso por local", () => {
  test("lista los locales por conversaciones y se puede ordenar por pedidos del bot", async ({ page }) => {
    await sesionSimulada(page, "ROLE_SUPERADMIN");
    await simularApi(page, {
      rutas: ({ path, url }) => {
        if (path !== "/superadmin/uso") return undefined;
        const mes = url.searchParams.get("mes") ?? ACTUAL;
        return {
          mes,
          locales: [
            { localId: 1, nombre: "Recoleta", telefono: "+5491198765432", plan: "PREMIUM", totales: totales(mes, { conversaciones: 90, pedidosBot: 10 }) },
            { localId: 2, nombre: "Palermo", telefono: "+5491187654321", plan: "ESTANDAR", totales: totales(mes, { conversaciones: 40, pedidosBot: 25 }) },
          ],
        };
      },
    });
    await page.goto("/superadmin/uso");
    await expect(page.getByRole("heading", { level: 1, name: "Uso por local" })).toBeVisible({ timeout: 30_000 });

    const filas = page.locator("tbody tr");
    await expect(filas.first()).toContainText("Recoleta");

    await page.getByRole("button", { name: "Pedidos bot", exact: true }).click();
    await expect(filas.first()).toContainText("Palermo");
    await expect(page.locator("th[aria-sort='descending']")).toContainText("Pedidos bot");

    const req = page.waitForRequest((r) => r.url().includes("/api/superadmin/uso") && r.url().includes(`mes=${ANTERIOR}`));
    await page.getByRole("button", { name: /^Mes anterior/ }).click();
    await req;
  });
});

for (const esquema of ESQUEMAS) {
  test.describe(`Uso del canal — accesibilidad AA, modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema });

    test("con datos y sin actividad", async ({ page }) => {
      await abrir(page, { vacios: [ANTERIOR] });
      await expect(page.getByText("128", { exact: true })).toBeVisible();
      await page.getByText("Ver datos en tabla", { exact: true }).click();
      await auditar(page, { contexto: "/admin/uso (con datos)" });

      await page.getByRole("button", { name: /^Mes anterior/ }).click();
      await expect(page.getByRole("heading", { name: /^Sin actividad del canal/ })).toBeVisible();
      await auditar(page, { contexto: "/admin/uso (sin actividad)" });
    });
  });
}
