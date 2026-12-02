import { defineConfig, devices } from "@playwright/test";

/**
 * Config de E2E. Requiere el backend corriendo en :8080
 * (ver `backend/docker-compose.local.yml`).
 *
 * El backend acepta CORS desde localhost:3000 por defecto, así que el dev server
 * del front corre ahí. Si el 3000 está ocupado, usá `E2E_PORT` (y sumá ese origen
 * a `CORS_ALLOWED_ORIGINS` del backend).
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);
const BASE_URL = `http://localhost:${PORT}`;
/** Backend contra el que corre el front de E2E (default :8080; `E2E_API_ORIGIN` para otro). */
const API_ORIGIN = process.env.E2E_API_ORIGIN ?? "http://localhost:8080";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    timeout: 120_000,
    reuseExistingServer: true,
    env: {
      NEXT_PUBLIC_API_URL: `${API_ORIGIN}/api`,
      NEXT_PUBLIC_WS_URL: API_ORIGIN,
    },
  },
});
