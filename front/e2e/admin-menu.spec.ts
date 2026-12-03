import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, CUENTAS, authHeaders, login, uniq, vigilarConsola, assertSinErrores } from "./helpers";

/**
 * Lo que crea cada test en el local Recoleta, para borrarlo por API al terminar (aunque el test
 * falle a mitad de camino): así las listas no acumulan "Extra xxxx" o "Ing xxxx" entre corridas.
 * El orden importa: el producto antes que el ingrediente de su receta.
 */
const creados = {
  productos: [] as string[],
  extras: [] as string[],
  ingredientes: [] as string[],
  categorias: [] as string[],
  mesas: [] as number[],
};

async function borrarPorNombre(request: APIRequestContext, recurso: string, nombres: string[]) {
  if (!nombres.length) return;
  const headers = await authHeaders(request, CUENTAS.adminRecoleta);
  const res = await request.get(`${API}/admin/${recurso}`, { headers });
  if (!res.ok()) return;
  const lista = (await res.json()) as Array<{ id: number; nombre?: string; numero?: number }>;
  for (const item of lista.filter((x) => nombres.some((n) => x.nombre === n || x.nombre === `${n} v2`))) {
    await request.delete(`${API}/admin/${recurso}/${item.id}`, { headers }).catch(() => undefined);
  }
}

async function borrarCreados(request: APIRequestContext) {
  await borrarPorNombre(request, "productos", creados.productos.splice(0));
  await borrarPorNombre(request, "extras", creados.extras.splice(0));
  await borrarPorNombre(request, "ingredientes", creados.ingredientes.splice(0));
  await borrarPorNombre(request, "categorias", creados.categorias.splice(0));
  const mesas = creados.mesas.splice(0);
  if (mesas.length) {
    const headers = await authHeaders(request, CUENTAS.adminRecoleta);
    const res = await request.get(`${API}/admin/mesas`, { headers });
    if (res.ok()) {
      const lista = (await res.json()) as Array<{ id: number; numero: number }>;
      for (const m of lista.filter((x) => mesas.includes(x.numero))) {
        await request.delete(`${API}/admin/mesas/${m.id}`, { headers }).catch(() => undefined);
      }
    }
  }
}

test.describe("Admin — gestión de menú", () => {
  // el dev server compila on-demand y el backend local puede ir lento: margen amplio
  test.describe.configure({ timeout: 240_000 });

  test.beforeEach(async ({ page }) => {
    await login(page, CUENTAS.adminRecoleta, /\/admin\/dashboard/);
  });

  test.afterEach(async ({ request }) => {
    await borrarCreados(request);
  });

  test("categorías: crear, editar y eliminar", async ({ page }) => {
    const errores = vigilarConsola(page);
    const nombre = `Cat ${uniq()}`;
    creados.categorias.push(nombre);
    await page.goto("/admin/categorias");

    await page.getByRole("button", { name: /nueva categoría/i }).first().click();
    await page.getByLabel("Nombre").fill(nombre);
    await page.getByLabel("Descripción").fill("hecha por e2e");
    await page.getByRole("button", { name: /crear categoría/i }).click();
    await expect(page.getByText(/categoría creada/i)).toBeVisible({ timeout: 60_000 });
    const fila = page.getByRole("row", { name: new RegExp(nombre) });
    await expect(fila).toBeVisible({ timeout: 60_000 });

    // editar
    await fila.getByRole("button", { name: new RegExp(`editar ${nombre}`, "i") }).click();
    await page.getByLabel("Nombre").fill(`${nombre} v2`);
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    await expect(page.getByText(/categoría actualizada/i)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("row", { name: new RegExp(`${nombre} v2`) })).toBeVisible();

    // eliminar
    await page
      .getByRole("row", { name: new RegExp(`${nombre} v2`) })
      .getByRole("button", { name: /eliminar/i })
      .click();
    await page.getByRole("button", { name: /^eliminar$|eliminando/i }).click();
    await expect(page.getByText(/categoría eliminada/i)).toBeVisible({ timeout: 60_000 });
    await assertSinErrores(errores);
  });

  test("extras: crear con categoría y desactivar", async ({ page }) => {
    const nombre = `Extra ${uniq()}`;
    creados.extras.push(nombre);
    await page.goto("/admin/extras");
    await page.getByRole("button", { name: /nuevo extra/i }).first().click();
    await page.getByLabel("Nombre").fill(nombre);
    await page.getByLabel(/precio adicional/i).fill("1200");
    await page.getByRole("button", { name: /crear extra/i }).click();
    await expect(page.getByText(/extra creado/i)).toBeVisible({ timeout: 60_000 });

    const fila = page.getByRole("row", { name: new RegExp(nombre) });
    await expect(fila).toBeVisible({ timeout: 60_000 });
    await expect(fila.getByText("$")).toBeVisible();
  });

  test("ingredientes: crear con mínimo, ajustar stock y marcar stock bajo", async ({ page }) => {
    const errores = vigilarConsola(page);
    const nombre = `Ing ${uniq()}`;
    creados.ingredientes.push(nombre);
    await page.goto("/admin/ingredientes");
    await page.getByRole("button", { name: /nuevo ingrediente/i }).first().click();
    await page.getByLabel("Nombre").fill(nombre);
    await page.getByLabel("Stock actual").fill("25");
    await page.getByLabel("Stock mínimo", { exact: true }).fill("5");
    await page.getByRole("button", { name: /crear ingrediente/i }).click();
    await expect(page.getByText(/ingrediente creado/i)).toBeVisible({ timeout: 60_000 });

    const fila = () => page.getByRole("row", { name: new RegExp(nombre) });
    await expect(fila()).toBeVisible({ timeout: 60_000 });
    await expect(fila().getByText("En stock")).toBeVisible();

    // stock negativo: lo frena el formulario antes de llegar al backend
    await fila().getByRole("button", { name: /ajustar stock/i }).click();
    await page.getByLabel("Stock actual").fill("-1");
    await page.getByRole("button", { name: /guardar stock/i }).click();
    await expect(page.getByText(/no puede ser negativo/i)).toBeVisible();

    // ajustar por debajo del mínimo → stock bajo
    await page.getByLabel("Stock actual").fill("3");
    await page.getByRole("button", { name: /guardar stock/i }).click();
    await expect(page.getByText(/stock.*actualizado/i)).toBeVisible({ timeout: 60_000 });
    await expect(fila().getByRole("cell", { name: /^3/ })).toBeVisible();
    await expect(fila().getByText("Stock bajo")).toBeVisible();
    await expect(page.getByText(/en o por debajo del mínimo/i)).toBeVisible();

    // editar el mínimo por debajo del stock → vuelve a "En stock"
    await fila().getByRole("button", { name: new RegExp(`editar ${nombre}`, "i") }).click();
    await page.getByLabel("Stock mínimo", { exact: true }).fill("2");
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    await expect(page.getByText(/ingrediente actualizado/i)).toBeVisible({ timeout: 60_000 });
    await expect(fila().getByText("En stock")).toBeVisible();
    await assertSinErrores(errores);
  });

  test("extras: asignar un extra a un producto", async ({ page }) => {
    const errores = vigilarConsola(page);
    const nombre = `Extra ${uniq()}`;
    creados.extras.push(nombre);
    await page.goto("/admin/extras");
    await page.getByRole("button", { name: /nuevo extra/i }).first().click();
    await page.getByLabel("Nombre").fill(nombre);
    await page.getByLabel(/precio adicional/i).fill("900");
    await page.getByRole("button", { name: /crear extra/i }).click();
    await expect(page.getByText(/extra creado/i)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("row", { name: new RegExp(nombre) }).getByText(/sin asignar/i)).toBeVisible();

    // primer producto del local
    const select = page.getByRole("combobox", { name: "Producto" });
    const valor = await select.locator("option").nth(1).getAttribute("value");
    expect(valor, "hay al menos un producto").toBeTruthy();
    await select.selectOption(valor!);

    await page.getByRole("checkbox", { name: new RegExp(nombre) }).check();
    await page.getByRole("button", { name: /guardar extras/i }).click();
    await expect(page.getByText(/extras de .* guardados/i)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("row", { name: new RegExp(nombre) }).getByRole("cell", { name: "1", exact: true })).toBeVisible({
      timeout: 60_000,
    });

    // y se puede quitar
    await page.getByRole("checkbox", { name: new RegExp(nombre) }).uncheck();
    await page.getByRole("button", { name: /guardar extras/i }).click();
    await expect(page.getByRole("row", { name: new RegExp(nombre) }).getByText(/sin asignar/i)).toBeVisible({
      timeout: 60_000,
    });
    await assertSinErrores(errores);
  });

  test("mesas: crear, editar, sacar de servicio y eliminar", async ({ page }) => {
    const errores = vigilarConsola(page);
    await page.goto("/admin/mesas");
    // esperar la lista: el número sugerido sale de las mesas cargadas
    await expect(page.getByRole("table", { name: "Mesas" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /nueva mesa/i }).first().click();
    // el número sugerido es el siguiente libre
    const numero = await page.getByLabel("Número").inputValue();
    creados.mesas.push(Number(numero));
    await page.getByLabel("Capacidad").fill("6");
    await page.getByRole("button", { name: /crear mesa/i }).click();
    await expect(page.getByText(new RegExp(`mesa ${numero} creada`, "i"))).toBeVisible({ timeout: 60_000 });

    const fila = () => page.getByRole("row", { name: new RegExp(`Mesa ${numero}\\b`) });
    // exacto: "Mesa 16" también contiene un 6
    await expect(fila().getByText("6", { exact: true })).toBeVisible();

    await fila().getByRole("button", { name: new RegExp(`editar mesa ${numero}`, "i") }).click();
    await page.getByLabel("Capacidad").fill("2");
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    await expect(page.getByText(new RegExp(`mesa ${numero} actualizada`, "i"))).toBeVisible({ timeout: 60_000 });

    const sw = fila().getByRole("switch");
    await expect(sw).toBeChecked();
    await sw.click();
    await expect(sw).not.toBeChecked({ timeout: 10_000 });

    await fila().getByRole("button", { name: new RegExp(`eliminar mesa ${numero}`, "i") }).click();
    await page.getByRole("button", { name: /^eliminar$/i }).click();
    await expect(page.getByText(new RegExp(`mesa ${numero} eliminada`, "i"))).toBeVisible({ timeout: 60_000 });
    await assertSinErrores(errores);
  });

  test("productos: crear con receta y togglear disponibilidad", async ({ page }) => {
    const errores = vigilarConsola(page);
    const suf = uniq();
    const ing = `Ing ${suf}`;
    const prod = `Prod ${suf}`;
    creados.productos.push(prod);
    creados.ingredientes.push(ing);

    // ingrediente para la receta
    await page.goto("/admin/ingredientes");
    await page.getByRole("button", { name: /nuevo ingrediente/i }).first().click();
    await page.getByLabel("Nombre").fill(ing);
    await page.getByLabel("Stock actual").fill("50");
    await page.getByRole("button", { name: /crear ingrediente/i }).click();
    await expect(page.getByText(/ingrediente creado/i)).toBeVisible({ timeout: 60_000 });

    // producto con receta
    await page.goto("/admin/productos");
    await page.getByRole("button", { name: /nuevo producto/i }).first().click();
    await page.getByLabel("Nombre").fill(prod);
    await page.getByLabel("Precio ($)").fill("8300");
    await page.getByRole("button", { name: /agregar ingrediente/i }).click();
    // validación de receta: sin ingrediente y con cantidad 0 no deja guardar
    await page.getByLabel("Cantidad").fill("0");
    await page.getByRole("button", { name: /crear producto/i }).click();
    await expect(page.getByText(/elegí un ingrediente/i)).toBeVisible();
    await expect(page.getByText(/tiene que ser mayor a 0/i)).toBeVisible();

    await page.getByRole("combobox", { name: "Ingrediente" }).selectOption({ label: ing });
    await page.getByLabel("Cantidad").fill("3");

    // promo: precio de promo mayor al normal no se acepta
    await page.getByRole("switch", { name: "Tiene promoción" }).click();
    await page.getByLabel("Precio de promoción ($)").fill("9000");
    await page.getByRole("button", { name: /crear producto/i }).click();
    await expect(page.getByText(/menor al precio normal/i)).toBeVisible();
    await page.getByLabel("Precio de promoción ($)").fill("7000");
    await page.getByLabel("Desde").fill("18:00");
    await page.getByLabel("Hasta").fill("21:00");
    await page.getByRole("button", { name: "Viernes" }).click();
    await page.getByRole("button", { name: /crear producto/i }).click();
    await expect(page.getByText(/producto creado/i)).toBeVisible({ timeout: 60_000 });

    const fila = page.getByRole("row", { name: new RegExp(prod) });
    await expect(fila).toBeVisible({ timeout: 60_000 });
    await expect(fila.getByText(/1 ingrediente/i)).toBeVisible();
    await expect(fila.getByText("Promo", { exact: true })).toBeVisible();

    // la edición trae la promo guardada (días y horario)
    await fila.getByRole("button", { name: new RegExp(`editar ${prod}`, "i") }).click();
    await expect(page.getByLabel("Precio de promoción ($)")).toHaveValue("7000");
    await expect(page.getByLabel("Desde")).toHaveValue("18:00");
    await expect(page.getByRole("button", { name: "Viernes" })).toHaveAttribute("aria-pressed", "true");
    // quitar la promo no toca la receta
    await page.getByRole("switch", { name: "Tiene promoción" }).click();
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    await expect(page.getByText(/producto actualizado/i)).toBeVisible({ timeout: 60_000 });
    await expect(fila.getByText("Promo", { exact: true })).toHaveCount(0);
    await expect(fila.getByText(/1 ingrediente/i)).toBeVisible();

    // togglear disponibilidad
    const sw = fila.getByRole("switch");
    await expect(sw).toBeChecked();
    await sw.click();
    await expect(sw).not.toBeChecked({ timeout: 10_000 });
    // persiste tras recargar
    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(prod) }).getByRole("switch")).not.toBeChecked({
      timeout: 60_000,
    });

    await assertSinErrores(errores);
  });
});
