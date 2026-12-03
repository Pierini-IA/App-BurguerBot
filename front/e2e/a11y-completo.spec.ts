import { test, expect, type Page } from "@playwright/test";
import { ESQUEMAS, auditar, nombreEsquema, type Esquema } from "./axe";
import {
  MANEJADA,
  responderJson,
  sesionSimulada,
  simularApi,
  type PlanSimulado,
  type RolSimulado,
  type RutaSimulada,
} from "./api-simulada";

/**
 * Accesibilidad (WCAG 2.1 AA, axe) de TODAS las rutas de la app, en claro y oscuro, con la
 * API simulada: no necesita el backend y corre en CI (proyecto `sin-backend`).
 *
 * A diferencia de los specs por pantalla, acá se audita la página entera, shell incluido
 * (sidebar, barra operativa, toggle de tema y cerrar sesión).
 *
 * Si se agrega una pantalla nueva, sumala a `RUTAS`.
 */

interface Ruta {
  ruta: string;
  nombre: string;
  rol?: RolSimulado;
  plan?: PlanSimulado;
  /** Rutas puntuales de la API para este caso (ej. un 402 de plan). */
  rutasApi?: RutaSimulada;
}

const RUTAS: Ruta[] = [
  // Públicas
  { ruta: "/login", nombre: "login" },
  { ruta: "/recuperar", nombre: "recuperar contraseña" },
  { ruta: "/restablecer?token=token-demo", nombre: "restablecer contraseña" },
  { ruta: "/restablecer", nombre: "restablecer sin token (enlace no válido)" },

  // Panel del local (ADMIN, plan PREMIUM)
  { ruta: "/admin/dashboard", nombre: "admin · dashboard", rol: "ROLE_ADMIN" },
  { ruta: "/admin/pedidos", nombre: "admin · pedidos", rol: "ROLE_ADMIN" },
  { ruta: "/admin/reservas", nombre: "admin · reservas", rol: "ROLE_ADMIN" },
  { ruta: "/admin/productos", nombre: "admin · productos", rol: "ROLE_ADMIN" },
  { ruta: "/admin/categorias", nombre: "admin · categorías", rol: "ROLE_ADMIN" },
  { ruta: "/admin/extras", nombre: "admin · extras", rol: "ROLE_ADMIN" },
  { ruta: "/admin/ingredientes", nombre: "admin · ingredientes", rol: "ROLE_ADMIN" },
  { ruta: "/admin/mesas", nombre: "admin · mesas", rol: "ROLE_ADMIN" },
  { ruta: "/admin/reportes", nombre: "admin · reportes", rol: "ROLE_ADMIN" },
  { ruta: "/admin/configuracion", nombre: "admin · configuración", rol: "ROLE_ADMIN" },
  { ruta: "/admin/estados", nombre: "admin · estados de pedidos", rol: "ROLE_ADMIN" },
  { ruta: "/admin/bot", nombre: "admin · bot", rol: "ROLE_ADMIN" },
  { ruta: "/admin/inbox", nombre: "admin · inbox", rol: "ROLE_ADMIN" },

  // Gating por plan
  {
    ruta: "/admin/reportes",
    nombre: "admin · reportes sin plan Premium (402)",
    rol: "ROLE_ADMIN",
    plan: "ESTANDAR",
    rutasApi: async ({ path, route }) => {
      if (!path.startsWith("/reportes")) return undefined;
      await responderJson(route, { status: 402, message: "Tu plan no incluye reportes avanzados" }, 402);
      return MANEJADA;
    },
  },
  { ruta: "/admin/configuracion", nombre: "admin · configuración en plan Básico", rol: "ROLE_ADMIN", plan: "BASICO" },
  // La API simulada responde 402 en /local/reservas sin SISTEMA_RESERVAS (como el backend, ADR-015).
  { ruta: "/admin/reservas", nombre: "admin · reservas sin el plan (402)", rol: "ROLE_ADMIN", plan: "BASICO" },

  // Operación
  { ruta: "/cocina", nombre: "cocina", rol: "ROLE_COCINA" },
  { ruta: "/mostrador", nombre: "mostrador", rol: "ROLE_MOSTRADOR" },

  // Plataforma
  { ruta: "/superadmin", nombre: "superadmin · resumen", rol: "ROLE_SUPERADMIN" },
  { ruta: "/superadmin/locales", nombre: "superadmin · locales", rol: "ROLE_SUPERADMIN" },
  { ruta: "/superadmin/usuarios", nombre: "superadmin · usuarios", rol: "ROLE_SUPERADMIN" },
];

/** Espera a que la pantalla termine de cargar: título visible, sin skeletons ni loaders. */
async function esperarPantalla(page: Page, esquema: Esquema) {
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator("html")).toHaveClass(new RegExp(esquema));
  // fin de las animaciones de entrada (fade/slide) para que axe mida el contraste final
  await page.waitForTimeout(500);
}

for (const esquema of ESQUEMAS) {
  test.describe(`Accesibilidad AA de todas las rutas — modo ${nombreEsquema(esquema)}`, () => {
    test.use({ colorScheme: esquema });
    test.describe.configure({ timeout: 90_000 });

    for (const r of RUTAS) {
      test(r.nombre, async ({ page }) => {
        if (r.rol) await sesionSimulada(page, r.rol);
        await simularApi(page, { plan: r.plan ?? "PREMIUM", rutas: r.rutasApi });
        await page.goto(r.ruta);
        if (r.rol) await expect(page).toHaveURL(new RegExp(r.ruta.split("?")[0].replace(/\//g, "\\/")));
        await esperarPantalla(page, esquema);
        await auditar(page, { contexto: `${r.ruta} (${nombreEsquema(esquema)})` });
      });
    }

    test("admin · configuración con errores de validación", async ({ page }) => {
      await sesionSimulada(page, "ROLE_ADMIN");
      await simularApi(page);
      await page.goto("/admin/configuracion");
      await esperarPantalla(page, esquema);
      await page.getByLabel("Pedidos por franja").fill("0");
      await page.getByRole("button", { name: /guardar cambios/i }).click();
      await expect(page.getByText(/número entero de 1 a 1000/i)).toBeVisible();
      await auditar(page, { contexto: `/admin/configuracion con errores (${nombreEsquema(esquema)})` });
    });

    test("shell mobile: barra inferior y subtabs", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await sesionSimulada(page, "ROLE_ADMIN");
      await simularApi(page);
      await page.goto("/admin/productos");
      await esperarPantalla(page, esquema);
      // En el celular las secciones van en la barra inferior y las pantallas, en los subtabs.
      const secciones = page.getByRole("navigation", { name: "Navegación principal" }).filter({ visible: true });
      await expect(secciones.getByRole("link", { name: "Menú" })).toHaveAttribute("aria-current", "true");
      await expect(page.getByRole("navigation", { name: "Pantallas de Menú" }).getByRole("link", { name: "Productos" }))
        .toHaveAttribute("aria-current", "page");
      await auditar(page, { contexto: `shell mobile (${nombreEsquema(esquema)})` });
    });
  });
}
