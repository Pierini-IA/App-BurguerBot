/**
 * Columnas de los tableros de Cocina y Mostrador con los nombres y colores del local (ADR-017).
 *
 * - Un paso salteado no tiene columna, salvo que le queden pedidos de antes del cambio de
 *   configuración (hay que poder terminarlos).
 * - Si el local no renombró la fase, el título es el de siempre ("Nuevos", "Listos para
 *   entregar"…): con la plantilla Clásico los tableros quedan exactamente como antes.
 *
 * Módulo puro, sin React, para testearlo sin navegador.
 */

import { EstadoPedido, type Pedido } from "@/types/api";
import type { FlujoEstados } from "@/types/estados";
import type { ColumnaTablero } from "@/components/operativo/TableroOperativo";
import { esNombreClasico, estaSalteada, mostrarColumna, nombreEstado, puntoEstado, tituloColumna } from "@/lib/pedidos/flujo";

function vacio(flujo: FlujoEstados, estado: EstadoPedido, clasico: string): string {
  return esNombreClasico(flujo, estado) ? clasico : `Ningún pedido en «${nombreEstado(flujo, estado)}».`;
}

/** Cocina: Nuevos → En preparación → Listos (con los nombres del local). */
export function columnasCocina(flujo: FlujoEstados, pedidos: readonly Pick<Pedido, "estado">[]): ColumnaTablero[] {
  const columnas: ColumnaTablero[] = [
    {
      id: "nuevos",
      titulo: tituloColumna(flujo, EstadoPedido.PENDIENTE, "Nuevos"),
      estados: [EstadoPedido.PENDIENTE, EstadoPedido.CONFIRMADO],
      vacio: vacio(flujo, EstadoPedido.PENDIENTE, "No hay pedidos nuevos."),
      acento: "marca",
      punto: puntoEstado(flujo, EstadoPedido.PENDIENTE),
    },
    {
      id: "preparacion",
      titulo: tituloColumna(flujo, EstadoPedido.EN_PREPARACION, "En preparación"),
      estados: [EstadoPedido.EN_PREPARACION],
      vacio: vacio(flujo, EstadoPedido.EN_PREPARACION, "Nada en la plancha."),
      acento: "neutro",
      punto: puntoEstado(flujo, EstadoPedido.EN_PREPARACION),
    },
    {
      id: "listos",
      titulo: tituloColumna(flujo, EstadoPedido.LISTO, "Listos"),
      estados: [EstadoPedido.LISTO],
      vacio: vacio(flujo, EstadoPedido.LISTO, "Ningún pedido esperando retiro."),
      acento: "hecho",
      punto: puntoEstado(flujo, EstadoPedido.LISTO),
    },
  ];
  return columnas.filter((col) => mostrarColumna(flujo, col.estados[0], pedidos));
}

/**
 * Mostrador: En cocina → Listos para entregar → En camino. "En cocina" junta nuevos y en
 * preparación, así que no depende de los nombres (siempre está).
 */
export function columnasMostrador(flujo: FlujoEstados, pedidos: readonly Pick<Pedido, "estado">[]): ColumnaTablero[] {
  const columnas: ColumnaTablero[] = [
    {
      id: "en-cocina",
      // Agrupa nuevos y en preparación: toma el nombre del local para la preparación ("En barra",
      // "Armando tu pote"), salvo que la saltee (rotisería) o no la haya renombrado.
      titulo: estaSalteada(flujo, EstadoPedido.EN_PREPARACION)
        ? "En cocina"
        : tituloColumna(flujo, EstadoPedido.EN_PREPARACION, "En cocina"),
      estados: [EstadoPedido.PENDIENTE, EstadoPedido.CONFIRMADO, EstadoPedido.EN_PREPARACION],
      vacio: "La cocina no tiene pedidos.",
      acento: "neutro",
    },
    {
      id: "listos",
      titulo: tituloColumna(flujo, EstadoPedido.LISTO, "Listos para entregar"),
      estados: [EstadoPedido.LISTO],
      vacio: vacio(flujo, EstadoPedido.LISTO, "Ningún pedido listo todavía."),
      acento: "marca",
      punto: puntoEstado(flujo, EstadoPedido.LISTO),
    },
    {
      id: "en-camino",
      titulo: tituloColumna(flujo, EstadoPedido.EN_CAMINO, "En camino"),
      estados: [EstadoPedido.EN_CAMINO],
      vacio: vacio(flujo, EstadoPedido.EN_CAMINO, "Ningún delivery en la calle."),
      acento: "hecho",
      punto: puntoEstado(flujo, EstadoPedido.EN_CAMINO),
    },
  ];
  return columnas.filter((col) => col.id === "en-cocina" || mostrarColumna(flujo, col.estados[0], pedidos));
}
