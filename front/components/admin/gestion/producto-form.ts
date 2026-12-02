import { z } from "zod";
import { parseDiasPromocion, type Producto, type ProductoFormData } from "@/types/producto";
import { nf } from "./piezas";

/** Días de la promo, en el orden y con el nombre que espera el backend. */
export const DIAS_SEMANA = [
  { valor: "MONDAY", corto: "Lun", largo: "Lunes" },
  { valor: "TUESDAY", corto: "Mar", largo: "Martes" },
  { valor: "WEDNESDAY", corto: "Mié", largo: "Miércoles" },
  { valor: "THURSDAY", corto: "Jue", largo: "Jueves" },
  { valor: "FRIDAY", corto: "Vie", largo: "Viernes" },
  { valor: "SATURDAY", corto: "Sáb", largo: "Sábado" },
  { valor: "SUNDAY", corto: "Dom", largo: "Domingo" },
] as const;

const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

/**
 * Todo se valida en un único `superRefine` para que los errores de todos los campos
 * (incluida la receta y la promo) aparezcan juntos al enviar.
 */
export const productoSchema = z
  .object({
    nombre: z.string(),
    descripcion: z.string(),
    precio: z.string(),
    categoriaId: z.string(),
    tipoProducto: z.enum(["CON_RECETA", "SIMPLE"]),
    permiteExtras: z.boolean(),
    esExtra: z.boolean(),
    receta: z.array(z.object({ ingredienteId: z.string(), cantidad: z.string() })),
    tienePromocion: z.boolean(),
    precioPromocion: z.string(),
    horaInicioPromo: z.string(),
    horaFinPromo: z.string(),
    diasPromocion: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    const err = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });

    if (!v.nombre.trim()) err(["nombre"], "Ingresá un nombre");
    else if (v.nombre.trim().length > 255) err(["nombre"], "Máximo 255 caracteres");
    if (v.descripcion.length > 500) err(["descripcion"], "Máximo 500 caracteres");

    const precio = num(v.precio);
    const precioOk = Number.isFinite(precio) && precio > 0;
    if (!precioOk) err(["precio"], "El precio debe ser mayor a 0");

    if (v.tipoProducto === "CON_RECETA") {
      const vistos = new Map<string, number>();
      v.receta.forEach((r, i) => {
        if (!r.ingredienteId) err(["receta", i, "ingredienteId"], "Elegí un ingrediente");
        else if (vistos.has(r.ingredienteId))
          err(["receta", i, "ingredienteId"], `Repetido: ya está en la fila ${(vistos.get(r.ingredienteId) ?? 0) + 1}`);
        else vistos.set(r.ingredienteId, i);
        const c = num(r.cantidad);
        if (!(Number.isFinite(c) && c > 0)) err(["receta", i, "cantidad"], "Tiene que ser mayor a 0");
      });
    }

    if (v.tienePromocion) {
      const pp = num(v.precioPromocion);
      if (!(Number.isFinite(pp) && pp > 0)) err(["precioPromocion"], "Ingresá el precio de promoción");
      else if (precioOk && pp >= precio) err(["precioPromocion"], "Tiene que ser menor al precio normal");

      const ini = v.horaInicioPromo;
      const fin = v.horaFinPromo;
      if (!!ini !== !!fin) err([ini ? "horaFinPromo" : "horaInicioPromo"], "Completá inicio y fin, o dejá los dos vacíos");
      else if (ini && fin && ini >= fin) err(["horaFinPromo"], "Tiene que ser posterior al inicio");
    }
  });

export type ProductoFormValues = z.infer<typeof productoSchema>;

export const PRODUCTO_VACIO: ProductoFormValues = {
  nombre: "",
  descripcion: "",
  precio: "",
  categoriaId: "",
  tipoProducto: "CON_RECETA",
  permiteExtras: true,
  esExtra: false,
  receta: [],
  tienePromocion: false,
  precioPromocion: "",
  horaInicioPromo: "",
  horaFinPromo: "",
  diasPromocion: [],
};

/** "12:30:00" → "12:30" */
const hhmm = (h?: string | null) => (h ? h.slice(0, 5) : "");

export function productoAFormulario(p: Producto): ProductoFormValues {
  return {
    nombre: p.nombre,
    descripcion: p.descripcion ?? "",
    precio: p.precio != null ? nf(Number(p.precio)) : "",
    categoriaId: p.categoria?.id ? String(p.categoria.id) : "",
    tipoProducto: p.tipoProducto ?? "CON_RECETA",
    permiteExtras: p.permiteExtras ?? true,
    esExtra: p.esExtra ?? false,
    receta: (p.recetas ?? []).map((r) => {
      const id = (r.ingrediente as { id?: number } | undefined)?.id ?? r.ingredienteId;
      return { ingredienteId: id != null ? String(id) : "", cantidad: nf(Number(r.cantidadRequerida ?? 0)) };
    }),
    tienePromocion: !!p.tienePromocion,
    precioPromocion: p.precioPromocion != null ? nf(Number(p.precioPromocion)) : "",
    horaInicioPromo: hhmm(p.horaInicioPromo),
    horaFinPromo: hhmm(p.horaFinPromo),
    diasPromocion: parseDiasPromocion(p.diasPromocion),
  };
}

/** Campos comunes al alta y la edición (sin promo, descripción ni categoría). */
export function datosBase(v: ProductoFormValues) {
  return {
    nombre: v.nombre.trim(),
    precio: Number(v.precio),
    tipoProducto: v.tipoProducto,
    permiteExtras: v.permiteExtras,
    esExtra: v.esExtra,
    // Un producto simple no descuenta stock: se manda la receta vacía explícitamente.
    recetas:
      v.tipoProducto === "CON_RECETA"
        ? v.receta.map((r) => ({ ingrediente: { id: Number(r.ingredienteId) }, cantidadRequerida: Number(r.cantidad) }))
        : [],
  } satisfies Partial<ProductoFormData>;
}

/**
 * Campos de la promoción para el PUT (siempre PUT: el alta la guarda con un PUT después del POST).
 * En el PUT parcial null = no tocar, así que sin horas se manda `quitarHorarioPromo` para
 * borrar el horario anterior (la promo pasa a valer todo el día).
 */
export function datosPromo(v: ProductoFormValues): Partial<ProductoFormData> {
  if (!v.tienePromocion) return { tienePromocion: false };
  return {
    tienePromocion: true,
    precioPromocion: Number(v.precioPromocion),
    ...(v.horaInicioPromo && v.horaFinPromo
      ? { horaInicioPromo: v.horaInicioPromo, horaFinPromo: v.horaFinPromo }
      : { quitarHorarioPromo: true }),
    // [] = todos los días
    diasPromocion: v.diasPromocion,
  };
}
