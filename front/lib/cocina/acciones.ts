/**
 * Acciones sobre un pedido desde Cocina y Mostrador.
 * La regla de qué puede hacer cada rol está en `./reglas` (pura, con tests);
 * acá solo se agrega la llamada al backend.
 */

import { cocinaApi } from "@/lib/api/cocina";
import { EstadoPedido, type Pedido } from "@/types/api";
import type { AccionTicket } from "./reglas";

export * from "./reglas";

/** Llama al endpoint correspondiente y devuelve el pedido actualizado. */
export function ejecutarAccion(id: number, accion: AccionTicket): Promise<Pedido> {
  switch (accion) {
    case "iniciar":
      return cocinaApi.iniciarPreparacion(id);
    case "listo":
      return cocinaApi.marcarListo(id);
    case "en-camino":
      return cocinaApi.marcarEnCamino(id);
    case "entregar":
      return cocinaApi.entregarPedido(id);
    case "cancelar":
      return cocinaApi.cambiarEstado(id, EstadoPedido.CANCELADO);
  }
}
