import { defineConfig, devices } from "@playwright/test";

/**
 * Config de E2E. Hay dos proyectos:
 * - `sin-backend`: specs con la API simulada (`e2e/api-simulada.ts`), tests unitarios que
 *   usan el runner y las redirecciones del proxy. Solo necesitan el front. Es lo que corre en CI.
 * - `con-backend`: el resto. Requieren el backend en :8080 con el seed demo
 *   (ver `backend/docker-compose.local.yml`).
 *
 * `npm run e2e` corre los dos; `npx playwright test --project=sin-backend` solo el primero.
 *
 * El backend acepta CORS desde localhost:3000 por defecto, así que el server del front corre
 * ahí. Si el 3000 está ocupado, usá `E2E_PORT` (y sumá ese origen a `CORS_ALLOWED_ORIGINS`).
 *
 * En CI (`CI=true`) se usa el build de producción (`next start`): el workflow corre antes
 * `npm run build` con las mismas `NEXT_PUBLIC_*`, porque Next las fija al compilar.
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);
const BASE_URL = `http://localhost:${PORT}`;
/** Backend contra el que corre el front de E2E (default :8080; `E2E_API_ORIGIN` para otro). */
const API_ORIGIN = process.env.E2E_API_ORIGIN ?? "http://localhost:8080";
const CI = !!process.env.CI;

/**
 * Specs que no tocan el backend real. Anclados al separador de carpeta: `a11y.spec.ts` no
 * tiene que agarrar `admin-gestion-a11y.spec.ts` (ese sí usa el backend).
 */
const SIN_BACKEND = [
  /[\\/]a11y\.spec\.ts$/,
  /[\\/]a11y-completo\.spec\.ts$/,
  /[\\/]admin-dashboard-pedidos-ui\.spec\.ts$/,
  /[\\/]acciones-pedido\.spec\.ts$/,
  /[\\/]route-access\.spec\.ts$/,
  /[\\/]proxy\.spec\.ts$/,
  /[\\/]admin-estados\.spec\.ts$/,
  /[\\/]admin-config-envio\.spec\.ts$/,
  /[\\/]mozo\.spec\.ts$/,
  /[\\/]admin-uso\.spec\.ts$/,
  /[\\/]caja\.spec\.ts$/,
  /[\\/]admin-config-mercado-pago\.spec\.ts$/,
  /[\\/]mozo-mapa-offline\.spec\.ts$/,
  /[\\/]nuevo-pedido-mercado-pago\.spec\.ts$/,
  // Simulan toda la API: no necesitan backend y así también corren en CI.
  /[\\/]admin-bot\.spec\.ts$/,
  /[\\/]admin-inbox\.spec\.ts$/,
];

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  timeout: 45_000,
  reporter: CI
    ? [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]]
    : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "sin-backend", testMatch: SIN_BACKEND, use: { ...devices["Desktop Chrome"] } },
    { name: "con-backend", testIgnore: SIN_BACKEND, use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: CI ? `npm run start -- --port ${PORT}` : `npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    timeout: 120_000,
    reuseExistingServer: !CI,
    env: {
      NEXT_PUBLIC_API_URL: `${API_ORIGIN}/api`,
      NEXT_PUBLIC_WS_URL: API_ORIGIN,
    },
  },
});
