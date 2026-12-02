/**
 * Lectura de los items de un pedido para Cocina, Mostrador y la comanda.
 * Puro (sin React ni API).
 */

import type { PedidoItem } from "@/types/api";

export interface ExtraItem {
  nombre: string;
  /** Precio adicional por unidad, si vino en la respuesta. */
  precio?: number;
}

/**
 * Extras de un item. El backend los manda en `extrasSeleccionados[].extra`
 * (ADR-007: se persisten y se cobran); algunas respuestas viejas usan `extras`.
 */
export function extrasDeItem(item: PedidoItem): ExtraItem[] {
  const vistos = new Set<string>();
  const salida: ExtraItem[] = [];
  const agregar = (nombre: string | undefined, precio: number | undefined) => {
    const limpio = nombre?.trim();
    if (!limpio || vistos.has(limpio)) return;
    vistos.add(limpio);
    salida.push(typeof precio === "number" ? { nombre: limpio, precio } : { nombre: limpio });
  };
  for (const sel of item.extrasSeleccionados ?? []) agregar(sel.extra?.nombre, sel.extra?.precioAdicional);
  for (const ex of item.extras ?? []) agregar(ex.nombre, ex.precioAdicional);
  return salida;
}

/**
 * Subtotal del item con extras: (precio + Σ extras) × cantidad.
 * Usa `precioUnitario` del backend si vino; si no, lo arma. `null` si no hay precio.
 */
export function subtotalItem(item: PedidoItem): number | null {
  if (typeof item.subtotal === "number") return item.subtotal;
  if (typeof item.precioUnitario === "number") return item.precioUnitario * item.cantidad;
  const base = item.producto?.precio;
  if (typeof base !== "number") return null;
  const extras = extrasDeItem(item).reduce((acc, e) => acc + (e.precio ?? 0), 0);
  return (base + extras) * item.cantidad;
}
