/**
 * Modo sin conexión del mozo (ADR-024). Lógica pura, sin React:
 *
 * - **Caché de lectura**: las mesas y el menú de la última carga buena, por local y con la hora,
 *   en localStorage. Si después falla la red, la pantalla muestra eso con un aviso.
 * - **Cola de comandas**: una comanda que no salió por falta de red se guarda con un id propio
 *   (`requestId`) y se manda sola cuando vuelve la conexión, de a una y en orden. El servidor
 *   usa ese id para no duplicarla si un reintento llega dos veces.
 *
 * Todo lo que toca localStorage pasa por un `Almacen` y está envuelto en try/catch: en modo
 * privado, sin espacio o con el almacenamiento bloqueado, la pantalla sigue andando (sin caché).
 */

import type { NuevaComandaRequest } from "@/lib/api/salon";

/** Lo que se usa de localStorage (en los tests, un Map). */
export interface Almacen {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

/** localStorage si se puede usar; `null` si no hay (SSR) o el navegador lo bloquea. */
export function almacenDelNavegador(): Almacen | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Errores de red
// ---------------------------------------------------------------------------

/**
 * ¿El pedido falló por la red (no llegó respuesta del servidor)? Un 4xx/5xx NO es de red: el
 * servidor contestó y ese error hay que mostrarlo. Un pedido cancelado a propósito tampoco.
 * Se mira la forma del error de axios para no atar esta lógica a axios.
 */
export function esErrorDeRed(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as { isAxiosError?: boolean; response?: unknown; code?: string; name?: string };
  if (err.code === "ERR_CANCELED" || err.name === "CanceledError" || err.name === "AbortError") return false;
  if (err.isAxiosError) return !err.response;
  // fetch: "TypeError: Failed to fetch"
  return err.name === "TypeError" && !("response" in err);
}

// ---------------------------------------------------------------------------
// Caché de lectura
// ---------------------------------------------------------------------------

/** Tope por entrada (en caracteres de JSON). Un menú enorme no se guarda antes que llenar el almacenamiento. */
export const CACHE_MAX_CARACTERES = 1_500_000;

const PREFIJO = "platto:salon";

export const claveCacheMesas = (telefonoLocal: string | null) => `${PREFIJO}:mesas:${telefonoLocal ?? "sin-local"}`;
export const claveCacheMenu = (telefonoLocal: string | null) => `${PREFIJO}:menu:${telefonoLocal ?? "sin-local"}`;
export const claveCola = (telefonoLocal: string | null) => `${PREFIJO}:cola:${telefonoLocal ?? "sin-local"}`;

export interface Cacheado<T> {
  /** Epoch ms de cuando se guardó (la hora de "datos de las HH:MM"). */
  guardadoEn: number;
  datos: T;
}

/** Guarda en la caché. `false` si no se pudo (muy grande, sin espacio, bloqueado). */
export function guardarCache<T>(almacen: Almacen | null, clave: string, datos: T, ahora: number = Date.now()): boolean {
  if (!almacen) return false;
  try {
    const json = JSON.stringify({ guardadoEn: ahora, datos } satisfies Cacheado<T>);
    if (json.length > CACHE_MAX_CARACTERES) {
      // Mejor sin caché que una vieja: se borra la anterior.
      almacen.removeItem(clave);
      return false;
    }
    almacen.setItem(clave, json);
    return true;
  } catch {
    return false;
  }
}

/** Lee de la caché; `null` si no hay o está rota. */
export function leerCache<T>(almacen: Almacen | null, clave: string): Cacheado<T> | null {
  if (!almacen) return null;
  try {
    const raw = almacen.getItem(clave);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Cacheado<T>>;
    if (!v || typeof v.guardadoEn !== "number" || v.datos === undefined || v.datos === null) return null;
    return { guardadoEn: v.guardadoEn, datos: v.datos as T };
  } catch {
    return null;
  }
}

/** "21:05": hora de los datos guardados, como se lee en Argentina. */
export function horaDeCache(guardadoEn: number): string {
  const d = new Date(guardadoEn);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Cola de comandas
// ---------------------------------------------------------------------------

/**
 * - PENDIENTE: espera la conexión.
 * - ENVIANDO: salió el pedido y no volvió la respuesta.
 * - RECHAZADA: el servidor la rechazó (sin stock, mesa deshabilitada…). No se reintenta sola:
 *   el mozo decide si reintentar o descartarla.
 */
export type EstadoEnCola = "PENDIENTE" | "ENVIANDO" | "RECHAZADA";

export interface ComandaEnCola {
  /** Id generado en el celular; viaja como `requestId`. */
  id: string;
  mesaId: number;
  mesaNumero: number;
  /** La mesa estaba libre: esta comanda la abre (lleva `comensales`). */
  abreMesa: boolean;
  /** Cuerpo listo para `POST /salon/mesas/{id}/comandas` (con `requestId` = `id`). */
  cuerpo: NuevaComandaRequest;
  /** Para mostrarla mientras no sale: "2× Bacon Premium". */
  resumen: Array<{ cantidad: number; producto: string }>;
  /** Total estimado en el celular. */
  total: number;
  creadaEn: number;
  estado: EstadoEnCola;
  /** Mensaje del servidor si la rechazó. */
  error?: string;
  intentos: number;
}

export type AccionCola =
  | { tipo: "cargar"; cola: ComandaEnCola[] }
  | { tipo: "encolar"; comanda: ComandaEnCola }
  | { tipo: "enviando"; id: string }
  | { tipo: "enviada"; id: string }
  | { tipo: "fallaRed"; id: string }
  | { tipo: "rechazada"; id: string; error: string }
  | { tipo: "reintentar"; id: string }
  | { tipo: "descartar"; id: string };

/** Reducer de la cola. Las comandas mantienen el orden en que se cargaron. */
export function colaReducer(cola: ComandaEnCola[], accion: AccionCola): ComandaEnCola[] {
  const cambiar = (id: string, f: (c: ComandaEnCola) => ComandaEnCola) => cola.map((c) => (c.id === id ? f(c) : c));
  switch (accion.tipo) {
    case "cargar":
      return accion.cola;
    case "encolar":
      return cola.some((c) => c.id === accion.comanda.id) ? cola : [...cola, accion.comanda];
    case "enviando":
      return cambiar(accion.id, (c) => ({ ...c, estado: "ENVIANDO", intentos: c.intentos + 1 }));
    case "enviada":
    case "descartar":
      return cola.filter((c) => c.id !== accion.id);
    case "fallaRed":
      return cambiar(accion.id, (c) => ({ ...c, estado: "PENDIENTE" }));
    case "rechazada":
      return cambiar(accion.id, (c) => ({ ...c, estado: "RECHAZADA", error: accion.error }));
    case "reintentar":
      return cambiar(accion.id, (c) => ({ ...c, estado: "PENDIENTE", error: undefined }));
  }
}

/** La próxima a mandar: la primera PENDIENTE, si no hay otra saliendo (de a una). */
export function siguienteParaEnviar(cola: ComandaEnCola[]): ComandaEnCola | null {
  if (cola.some((c) => c.estado === "ENVIANDO")) return null;
  return cola.find((c) => c.estado === "PENDIENTE") ?? null;
}

/** Comandas que todavía no llegaron al servidor (pendientes, saliendo o rechazadas). */
export const sinEnviar = (cola: ComandaEnCola[]) => cola.length;

export function guardarCola(almacen: Almacen | null, clave: string, cola: ComandaEnCola[]): boolean {
  if (!almacen) return false;
  try {
    if (cola.length === 0) almacen.removeItem(clave);
    else almacen.setItem(clave, JSON.stringify(cola));
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee la cola guardada. Una que quedó ENVIANDO (se cerró la app a mitad de camino) vuelve a
 * PENDIENTE: el `requestId` evita que se duplique si en realidad había llegado.
 */
export function leerCola(almacen: Almacen | null, clave: string): ComandaEnCola[] {
  if (!almacen) return [];
  try {
    const raw = almacen.getItem(clave);
    if (!raw) return [];
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((c): c is ComandaEnCola => !!c && typeof c.id === "string" && typeof c.mesaId === "number" && !!c.cuerpo)
      .map((c) => (c.estado === "ENVIANDO" ? { ...c, estado: "PENDIENTE" as const } : c));
  } catch {
    return [];
  }
}

/** Arma la entrada de la cola para una comanda que no pudo salir. */
export function nuevaEnCola(opts: {
  id: string;
  mesaId: number;
  mesaNumero: number;
  cuerpo: NuevaComandaRequest;
  resumen: Array<{ cantidad: number; producto: string }>;
  total: number;
  ahora?: number;
}): ComandaEnCola {
  return {
    id: opts.id,
    mesaId: opts.mesaId,
    mesaNumero: opts.mesaNumero,
    abreMesa: opts.cuerpo.comensales != null,
    cuerpo: { ...opts.cuerpo, requestId: opts.id },
    resumen: opts.resumen,
    total: opts.total,
    creadaEn: opts.ahora ?? Date.now(),
    estado: "PENDIENTE",
    intentos: 0,
  };
}

/** Lo que la cola le agrega a cada mesa en pantalla. */
export interface ColaDeMesa {
  comandas: ComandaEnCola[];
  /** Cuántas rechazó el servidor. */
  rechazadas: number;
  /** Total estimado de lo que no salió. */
  total: number;
  /** Comensales de la comanda que abre la mesa (si alguna la abre). */
  comensales: number | null;
}

export function colaPorMesa(cola: ComandaEnCola[]): Map<number, ColaDeMesa> {
  const res = new Map<number, ColaDeMesa>();
  for (const c of cola) {
    const actual = res.get(c.mesaId) ?? { comandas: [], rechazadas: 0, total: 0, comensales: null };
    actual.comandas.push(c);
    if (c.estado === "RECHAZADA") actual.rechazadas++;
    actual.total += c.total;
    if (c.abreMesa && actual.comensales == null) actual.comensales = c.cuerpo.comensales ?? null;
    res.set(c.mesaId, actual);
  }
  return res;
}
