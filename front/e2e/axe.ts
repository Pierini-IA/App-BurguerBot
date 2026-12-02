import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/** Reglas de WCAG 2.1 A y AA que corre axe en todos los specs de accesibilidad. */
export const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

export const ESQUEMAS = ["light", "dark"] as const;
export type Esquema = (typeof ESQUEMAS)[number];

export const nombreEsquema = (e: Esquema) => (e === "light" ? "claro" : "oscuro");

interface OpcionesAuditoria {
  /** Texto para el mensaje de error (ej. la ruta y el estado auditado). */
  contexto?: string;
  /** Audita solo esto (ej. "main" para dejar afuera el shell). */
  include?: string;
  /** Deja afuera esto (ej. "aside"). */
  exclude?: string;
}

/** Corre axe con WCAG 2.1 AA y falla con un resumen legible de cada violación. */
export async function auditar(page: Page, opciones: OpcionesAuditoria = {}) {
  let builder = new AxeBuilder({ page }).withTags(WCAG_AA);
  if (opciones.include) builder = builder.include(opciones.include);
  if (opciones.exclude) builder = builder.exclude(opciones.exclude);
  const resultado = await builder.analyze();
  const resumen = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`
  );
  const donde = opciones.contexto ? ` en ${opciones.contexto}` : "";
  expect(resumen, `violaciones de axe${donde}:\n${resumen.join("\n")}`).toEqual([]);
}

/** Recorre la página para que entren todas las animaciones de "aparecer al hacer scroll". */
export async function revelarTodo(page: Page) {
  await page.evaluate(async () => {
    const paso = Math.max(200, Math.floor(window.innerHeight * 0.6));
    for (let y = 0; y <= document.body.scrollHeight; y += paso) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  // las entradas duran 0.6 s (+ el stagger); damos margen para que terminen
  await page.waitForTimeout(1500);
}
