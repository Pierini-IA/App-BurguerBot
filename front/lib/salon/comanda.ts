/**
 * Lógica pura de la pantalla de mozo: la comanda que se está armando, la propina y los textos
 * de estado de las mesas. Los precios reutilizan las reglas del alta de mostrador
 * (`lib/pedidos/nuevo-pedido.ts`); el total real lo calcula el servidor.
 */

import type { ProductoMenu } from "@/lib/api/menu";
import type { EstadoMesa, MesaSalon, NuevaComandaRequest } from "@/lib/api/salon";
import { extrasActivos, subtotalLinea, type LineaPedido } from "@/lib/pedidos/nuevo-pedido";

/** Una línea de la comanda en armado: producto, cantidad, extras y la nota para cocina. */
export interface LineaComanda extends LineaPedido {
  nota: string;
}

export const NOTA_MAX = 200;

export const ETIQUETA_ESTADO_MESA: Record<EstadoMesa, string> = {
  LIBRE: "Libre",
  OCUPADA: "Ocupada",
  CUENTA_PEDIDA: "Pidió la cuenta",
};

/** Extras que van siempre con el producto (no se pueden quitar). */
export function extrasObligatorios(producto: ProductoMenu): number[] {
  return extrasActivos(producto)
    .filter((e) => e.esObligatorio)
    .map((e) => e.id);
}

/**
 * Suma un producto a la comanda. Si ya hay una línea igual sin personalizar (mismos extras de
 * base y sin nota) le suma una unidad; si no, abre una línea nueva.
 */
export function agregarProducto(lineas: LineaComanda[], producto: ProductoMenu, clave: string): LineaComanda[] {
  const base = extrasObligatorios(producto);
  const igual = lineas.find(
    (l) =>
      l.producto.id === producto.id &&
      !l.nota.trim() &&
      l.extrasIds.length === base.length &&
      l.extrasIds.every((id) => base.includes(id))
  );
  if (igual) return lineas.map((l) => (l === igual ? { ...l, cantidad: l.cantidad + 1 } : l));
  return [...lineas, { clave, producto, cantidad: 1, extrasIds: base, nota: "" }];
}

/** Cambia la cantidad de una línea; al llegar a cero la saca. */
export function cambiarCantidad(lineas: LineaComanda[], clave: string, delta: number): LineaComanda[] {
  return lineas.flatMap((l) => {
    if (l.clave !== clave) return [l];
    const cantidad = l.cantidad + delta;
    return cantidad < 1 ? [] : [{ ...l, cantidad }];
  });
}

/** Unidades de un producto ya cargadas en la comanda (sumando todas sus líneas). */
export function unidadesDe(lineas: LineaComanda[], productoId: number): number {
  return lineas.filter((l) => l.producto.id === productoId).reduce((s, l) => s + l.cantidad, 0);
}

export function unidadesTotales(lineas: LineaComanda[]): number {
  return lineas.reduce((s, l) => s + l.cantidad, 0);
}

export function totalComanda(lineas: LineaComanda[], ahora: Date = new Date()): number {
  return lineas.reduce((s, l) => s + subtotalLinea(l, ahora), 0);
}

/** Cuerpo de `POST /api/salon/mesas/{id}/comandas`. */
export function armarComanda(lineas: LineaComanda[], comensales?: number): NuevaComandaRequest {
  return {
    ...(comensales != null ? { comensales } : {}),
    items: lineas.map((l) => {
      const nota = l.nota.trim();
      return {
        productoId: l.producto.id,
        cantidad: l.cantidad,
        extrasIds: l.extrasIds.filter((id) => extrasActivos(l.producto).some((e) => e.id === id)),
        ...(nota ? { observaciones: nota.slice(0, NOTA_MAX) } : {}),
      };
    }),
  };
}

/** Propinas sugeridas, en porcentaje del total. */
export const PROPINAS_SUGERIDAS = [0, 10, 15] as const;

/** Propina en pesos para un porcentaje, redondeada a pesos enteros. */
export function propinaDe(total: number, porcentaje: number): number {
  return Math.round((total * porcentaje) / 100);
}

/** Lee un monto escrito a mano ("1.500", "1500,50"). Vacío = 0; `null` si no es un número válido ≥ 0. */
export function leerMonto(texto: string): number | null {
  const limpio = texto.trim().replace(/\$/g, "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpio) return 0;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** "25 min" / "1 h 10" desde que se abrió la mesa. */
export function tiempoAbierta(abiertaEn: string | null, ahoraMs: number = Date.now()): string | null {
  if (!abiertaEn) return null;
  const inicio = new Date(abiertaEn).getTime();
  if (Number.isNaN(inicio)) return null;
  const min = Math.max(0, Math.floor((ahoraMs - inicio) / 60_000));
  if (min < 60) return `${min} min`;
  const resto = min % 60;
  return `${Math.floor(min / 60)} h${resto ? ` ${String(resto).padStart(2, "0")}` : ""}`;
}

/** Resumen del salón para la cabecera. */
export function resumenSalon(mesas: MesaSalon[]): { libres: number; ocupadas: number; cuenta: number; listas: number } {
  return {
    libres: mesas.filter((m) => m.estado === "LIBRE").length,
    ocupadas: mesas.filter((m) => m.estado === "OCUPADA").length,
    cuenta: mesas.filter((m) => m.estado === "CUENTA_PEDIDA").length,
    listas: mesas.reduce((s, m) => s + (m.comandasListas ?? 0), 0),
  };
}

/** Mesas que pasaron a tener más comandas listas que antes (para avisarle al mozo). */
export function mesasConNuevasListas(antes: MesaSalon[], ahora: MesaSalon[]): MesaSalon[] {
  const previas = new Map(antes.map((m) => [m.id, m.comandasListas ?? 0]));
  return ahora.filter((m) => (m.comandasListas ?? 0) > (previas.get(m.id) ?? 0));
}
