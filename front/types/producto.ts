/**
 * Tipos relacionados con productos, ingredientes, extras y categorías
 */

/**
 * Unidad de medida para ingredientes. Coincide con el enum `UnidadMedida` del backend.
 */
export enum UnidadMedida {
  UNIDAD = "UNIDAD",
  FETA = "FETA",
  HOJA = "HOJA",
  RODAJA = "RODAJA",
  PORCION = "PORCION",
  PUNADO = "PUNADO",
  GRAMO = "GRAMO",
  KILOGRAMO = "KILOGRAMO",
  MILILITRO = "MILILITRO",
  LITRO = "LITRO",
}

/** Etiqueta legible (plural) para cada unidad. */
export const UNIDAD_MEDIDA_LABEL: Record<UnidadMedida, string> = {
  [UnidadMedida.UNIDAD]: "Unidades",
  [UnidadMedida.FETA]: "Fetas",
  [UnidadMedida.HOJA]: "Hojas",
  [UnidadMedida.RODAJA]: "Rodajas",
  [UnidadMedida.PORCION]: "Porciones",
  [UnidadMedida.PUNADO]: "Puñados",
  [UnidadMedida.GRAMO]: "Gramos (g)",
  [UnidadMedida.KILOGRAMO]: "Kilos (kg)",
  [UnidadMedida.MILILITRO]: "Mililitros (ml)",
  [UnidadMedida.LITRO]: "Litros (l)",
};

/** Texto corto para mostrar al lado de una cantidad ("12 unidades", "250 g", "1,5 l"). */
export const UNIDAD_MEDIDA_CORTA: Record<UnidadMedida, string> = {
  [UnidadMedida.UNIDAD]: "unidades",
  [UnidadMedida.FETA]: "fetas",
  [UnidadMedida.HOJA]: "hojas",
  [UnidadMedida.RODAJA]: "rodajas",
  [UnidadMedida.PORCION]: "porciones",
  [UnidadMedida.PUNADO]: "puñados",
  [UnidadMedida.GRAMO]: "g",
  [UnidadMedida.KILOGRAMO]: "kg",
  [UnidadMedida.MILILITRO]: "ml",
  [UnidadMedida.LITRO]: "l",
};

/** Grupos del selector de unidad: las de cocina (se cuentan) y las de peso y volumen (ADR-017). */
export const GRUPOS_UNIDAD_MEDIDA: { titulo: string; unidades: UnidadMedida[] }[] = [
  {
    titulo: "Por pieza",
    unidades: [
      UnidadMedida.UNIDAD,
      UnidadMedida.PORCION,
      UnidadMedida.FETA,
      UnidadMedida.HOJA,
      UnidadMedida.RODAJA,
      UnidadMedida.PUNADO,
    ],
  },
  {
    titulo: "Peso y volumen",
    unidades: [UnidadMedida.GRAMO, UnidadMedida.KILOGRAMO, UnidadMedida.MILILITRO, UnidadMedida.LITRO],
  },
];

/**
 * Referencia mínima al local (el backend serializa el objeto completo,
 * pero en el front solo usamos id/nombre).
 */
export interface LocalRef {
  id: number;
  nombre?: string;
}

/**
 * Ingrediente del local. Coincide con la entidad `Ingrediente` del backend.
 */
export interface Ingrediente {
  id: number;
  nombre: string;
  stockActual: number;
  unidadMedida: UnidadMedida;
  local?: LocalRef;
  /**
   * Umbral de stock bajo (opcional). En o por debajo de este valor el ingrediente
   * se marca como "stock bajo". `null` = sin alerta.
   */
  stockMinimo?: number | null;
}

/**
 * Datos para crear/editar ingrediente.
 */
export interface IngredienteFormData {
  nombre: string;
  stockActual: number;
  unidadMedida: UnidadMedida;
  /** En el PUT reemplaza el valor: null = sin alerta de stock bajo. */
  stockMinimo?: number | null;
}

/**
 * Item de receta: un ingrediente y la cantidad que consume el producto.
 * Coincide con la entidad `Receta` del backend.
 */
export interface RecetaItem {
  id?: number;
  ingredienteId?: number;
  ingrediente?: Ingrediente | { id: number };
  cantidadRequerida: number;
}

/**
 * Producto del menú. Coincide con la entidad `Producto` del backend.
 */
export interface Producto {
  id: number;
  nombre: string;
  descripcion?: string;
  precio: number;
  precioBase?: number;
  precioPromocion?: number;
  tienePromocion?: boolean;
  /** true = producto sin stock o "cortado" manualmente desde el panel. */
  estaAgotado: boolean;
  permiteExtras?: boolean;
  tipoProducto?: TipoProducto;
  esExtra?: boolean;
  /** "HH:mm:ss" tal como lo serializa el backend. */
  horaInicioPromo?: string | null;
  horaFinPromo?: string | null;
  /**
   * Días de la promo. El backend lo guarda como texto JSON (`["MONDAY","FRIDAY"]`);
   * `null` = todos los días. Leerlo con `parseDiasPromocion`.
   */
  diasPromocion?: string | string[] | null;
  /** Extras asociados al producto (los que el cliente puede sumarle). */
  extras?: ProductoExtraRef[];
  recetas?: RecetaItem[];
  categoria?: Categoria;
  local?: LocalRef;
  /** URL de imagen. El backend todavía no lo persiste. */
  imagen?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type TipoProducto = "SIMPLE" | "CON_RECETA";

/** Asociación producto-extra tal como viene en el GET de productos. */
export interface ProductoExtraRef {
  id: { productoId: number; extraId: number };
  esObligatorio: boolean;
}

/** Item del `PUT /admin/productos/{id}/extras`. */
export interface ProductoExtraAsignacion {
  extraId: number;
  esObligatorio?: boolean;
}

/** Lee `diasPromocion` del backend (texto JSON o lista) como lista de días en inglés. */
export function parseDiasPromocion(valor: Producto["diasPromocion"]): string[] {
  if (!valor) return [];
  if (Array.isArray(valor)) return valor;
  try {
    const lista: unknown = JSON.parse(valor);
    return Array.isArray(lista) ? lista.map(String) : [];
  } catch {
    return valor
      .split(",")
      .map((d) => d.replace(/["[\]\s]/g, ""))
      .filter(Boolean);
  }
}

/**
 * Datos para crear/editar producto.
 * Categoría y receta se envían como objetos anidados con `id`.
 *
 * En el PUT (edición) la semántica es parcial: lo que no se manda no se toca.
 * `descripcion: ""` la borra, `categoria: { id: null }` la quita y
 * `recetas: []` vacía la receta (omitir `recetas` la deja como está).
 */
export interface ProductoFormData {
  nombre: string;
  descripcion?: string;
  precio: number;
  categoria?: { id: number | null };
  recetas?: { ingrediente: { id: number }; cantidadRequerida: number }[];
  tipoProducto?: TipoProducto;
  permiteExtras?: boolean;
  esExtra?: boolean;
  tienePromocion?: boolean;
  precioPromocion?: number;
  /** "HH:mm" */
  horaInicioPromo?: string;
  /** "HH:mm" */
  horaFinPromo?: string;
  /** true = borrar el horario de la promo (null en el PUT significa "no tocar"). */
  quitarHorarioPromo?: boolean;
  /** Días en inglés (MONDAY…SUNDAY). En el PUT, [] = todos los días. */
  diasPromocion?: string[];
}

/**
 * Categoría de productos
 */
export interface Categoria {
  id: number;
  nombre: string;
  descripcion?: string;
  localId: number;
  localNombre?: string;
  orden: number;
  activo: boolean;
  /** Solo en respuestas: cuántos productos usan la categoría. */
  cantidadProductos?: number;
  /** Solo en respuestas: cuántos extras cuelgan de la categoría. */
  cantidadExtras?: number;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Datos para crear/editar categoría
 */
export interface CategoriaFormData {
  nombre: string;
  descripcion?: string;
  orden?: number;
  activo?: boolean;
}

/**
 * Extra (adicional) para productos
 */
export interface Extra {
  id: number;
  nombre: string;
  descripcion?: string;
  precioAdicional: number;
  localId: number;
  localNombre?: string;
  categoriaId?: number;
  categoriaNombre?: string;
  categoria?: Categoria;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Datos para crear/editar extra
 */
export interface ExtraFormData {
  nombre: string;
  descripcion?: string;
  precioAdicional: number;
  categoriaId?: number;
  activo?: boolean;
}

/**
 * Relación producto-extra
 */
export interface ProductoExtra {
  productoId: number;
  extraId: number;
  esObligatorio: boolean;
}
