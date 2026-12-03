/**
 * Lógica pura del mapa del salón (ADR-024): una grilla lógica de 24 columnas x 16 filas donde
 * cada mesa ocupa una celda. La usan el editor del admin (`/admin/mesas`, pestaña Mapa) y la
 * vista de mapa del mozo.
 */

import type { FormaMesa } from "@/types/api";

export const MAPA_COLUMNAS = 24;
export const MAPA_FILAS = 16;

/** Celda mínima en pantalla: con el margen interno, la mesa sigue siendo un blanco táctil de 44 px o más. */
export const CELDA_MIN = 72;
export const CELDA_MAX = 120;

export const FORMAS: Array<{ valor: FormaMesa; nombre: string }> = [
  { valor: "CUADRADA", nombre: "Cuadrada" },
  { valor: "REDONDA", nombre: "Redonda" },
  { valor: "RECTANGULAR", nombre: "Rectangular" },
];

export const SECTOR_MAX = 40;

/** Lo mínimo que hace falta para ubicar una mesa. */
export interface MesaEnMapa {
  id: number;
  numero: number;
  posX?: number | null;
  posY?: number | null;
  forma?: FormaMesa | null;
  sector?: string | null;
}

export interface Celda {
  x: number;
  y: number;
}

export function estaUbicada<T extends Pick<MesaEnMapa, "posX" | "posY">>(m: T): m is T & { posX: number; posY: number } {
  return m.posX != null && m.posY != null;
}

/** ¿Hay al menos una mesa ubicada? Sin ninguna, el mozo ni ve el botón "Mapa". */
export function hayMapa(mesas: MesaEnMapa[]): boolean {
  return mesas.some(estaUbicada);
}

/** Sectores con nombre, sin repetir y en orden alfabético. */
export function sectoresDe(mesas: MesaEnMapa[]): string[] {
  const set = new Set<string>();
  for (const m of mesas) {
    const s = m.sector?.trim();
    if (s) set.add(s);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "es"));
}

/**
 * Rectángulo que ocupan las mesas ubicadas (para no dibujar 24 x 16 celdas cuando el salón usa
 * un rincón). Sin mesas ubicadas devuelve `null`.
 */
export function limitesMapa(mesas: MesaEnMapa[]): { x0: number; y0: number; columnas: number; filas: number } | null {
  const ubicadas = mesas.filter(estaUbicada);
  if (ubicadas.length === 0) return null;
  const xs = ubicadas.map((m) => m.posX);
  const ys = ubicadas.map((m) => m.posY);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x0, y0, columnas: Math.max(...xs) - x0 + 1, filas: Math.max(...ys) - y0 + 1 };
}

/**
 * Tamaño de celda en px para que `columnas` entren en `ancho`. Nunca baja de `CELDA_MIN` (si no
 * entran, el contenedor del mapa scrollea en horizontal) ni pasa de `CELDA_MAX`.
 */
export function tamCelda(ancho: number, columnas: number): number {
  if (!Number.isFinite(ancho) || ancho <= 0 || columnas <= 0) return CELDA_MIN;
  return Math.max(CELDA_MIN, Math.min(CELDA_MAX, Math.floor(ancho / columnas)));
}

/** La mesa que está en esa celda (salvo `exceptoId`), si hay. */
export function mesaEn<T extends MesaEnMapa>(mesas: T[], x: number, y: number, exceptoId?: number): T | undefined {
  return mesas.find((m) => m.id !== exceptoId && m.posX === x && m.posY === y);
}

/** Celda de destino de una flecha del teclado, o `null` si se sale de la grilla. */
export function celdaConFlecha(desde: Celda, tecla: string): Celda | null {
  const delta: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const d = delta[tecla];
  if (!d) return null;
  const x = desde.x + d[0];
  const y = desde.y + d[1];
  if (x < 0 || y < 0 || x >= MAPA_COLUMNAS || y >= MAPA_FILAS) return null;
  return { x, y };
}

/** Primera celda libre recorriendo por filas (para ubicar con el teclado una mesa que no estaba). */
export function primeraCeldaLibre(mesas: MesaEnMapa[]): Celda | null {
  for (let y = 0; y < MAPA_FILAS; y++) {
    for (let x = 0; x < MAPA_COLUMNAS; x++) {
      if (!mesaEn(mesas, x, y)) return { x, y };
    }
  }
  return null;
}

/**
 * Mueve una mesa a una celda. Si la celda está ocupada por otra, la otra pasa al lugar de la
 * que se movió (o queda sin ubicar si la movida venía de la bandeja): así nunca hay dos mesas
 * en la misma celda. `null` como destino = sacarla del mapa.
 */
export function moverMesa<T extends MesaEnMapa>(mesas: T[], id: number, destino: Celda | null): T[] {
  const movida = mesas.find((m) => m.id === id);
  if (!movida) return mesas;
  const origen: Celda | null = estaUbicada(movida) ? { x: movida.posX, y: movida.posY } : null;
  const ocupante = destino ? mesaEn(mesas, destino.x, destino.y, id) : undefined;
  return mesas.map((m) => {
    if (m.id === id) return { ...m, posX: destino?.x ?? null, posY: destino?.y ?? null };
    if (ocupante && m.id === ocupante.id) return { ...m, posX: origen?.x ?? null, posY: origen?.y ?? null };
    return m;
  });
}

/** Pares de mesas que comparten celda (debería ser siempre vacío; el servidor responde 400 si no). */
export function choques(mesas: MesaEnMapa[]): Array<[number, number]> {
  const vistas = new Map<string, number>();
  const res: Array<[number, number]> = [];
  for (const m of [...mesas].sort((a, b) => a.numero - b.numero)) {
    if (!estaUbicada(m)) continue;
    const clave = `${m.posX}:${m.posY}`;
    const otra = vistas.get(clave);
    if (otra != null) res.push([otra, m.numero]);
    else vistas.set(clave, m.numero);
  }
  return res;
}

/** Texto de una celda para lectores de pantalla: "columna 3, fila 2" (base 1, como se cuenta). */
export function nombreCelda(c: Celda): string {
  return `columna ${c.x + 1}, fila ${c.y + 1}`;
}

/** Normaliza el sector como lo guarda el servidor: sin espacios de más y vacío = `null`. */
export function normalizarSector(s: string | null | undefined): string | null {
  const limpio = (s ?? "").trim().replace(/\s+/g, " ");
  return limpio ? limpio.slice(0, SECTOR_MAX) : null;
}

/** Mesas que cambiaron respecto de lo guardado (lo que manda "Guardar mapa"). */
export function cambiosDelMapa<T extends MesaEnMapa>(guardadas: T[], editadas: T[]): T[] {
  const antes = new Map(guardadas.map((m) => [m.id, m]));
  return editadas.filter((m) => {
    const a = antes.get(m.id);
    return (
      !a ||
      (a.posX ?? null) !== (m.posX ?? null) ||
      (a.posY ?? null) !== (m.posY ?? null) ||
      (a.forma ?? "CUADRADA") !== (m.forma ?? "CUADRADA") ||
      normalizarSector(a.sector) !== normalizarSector(m.sector)
    );
  });
}
