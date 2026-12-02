/**
 * Mensajes para los errores al cambiar el estado de un pedido (ADR-007).
 * Puro: lee el error con la forma de axios sin importar axios, así se testea sin navegador.
 */

export interface ErrorAccion {
  /** Mensaje para el toast. */
  mensaje: string;
  /** HTTP status, si vino del backend. */
  status?: number;
  /**
   * El tablero quedó desactualizado (409: otro usuario lo movió, o la transición ya
   * no existe) y conviene volver a pedir los pedidos.
   */
  resincronizar: boolean;
}

function leer(error: unknown): { status?: number; detalle?: string } {
  if (!error || typeof error !== "object") return {};
  const res = (error as { response?: { status?: unknown; data?: unknown } }).response;
  const status = typeof res?.status === "number" ? res.status : undefined;
  const data = res?.data as { message?: unknown } | undefined;
  const detalle = typeof data?.message === "string" && data.message.trim() ? data.message.trim() : undefined;
  return { status, detalle };
}

/** Traduce el error de una acción a un mensaje claro para quien está operando. */
export function mensajeErrorAccion(error: unknown, pedidoId?: number): ErrorAccion {
  const { status, detalle } = leer(error);
  const ref = pedidoId != null ? ` el pedido #${pedidoId}` : " este pedido";

  if (status === 403) {
    return {
      status,
      resincronizar: false,
      mensaje: `Tu usuario no puede hacer este cambio sobre${ref}.` + (detalle ? ` ${detalle}` : ""),
    };
  }
  if (status === 409) {
    return {
      status,
      resincronizar: true,
      mensaje:
        `${ref.trim().replace(/^./, (c) => c.toUpperCase())} ya cambió de estado o no admite ese paso. Actualizamos el tablero.` +
        (detalle ? ` (${detalle})` : ""),
    };
  }
  if (status === 404) {
    return { status, resincronizar: true, mensaje: `No encontramos${ref}. Actualizamos el tablero.` };
  }
  if (status === undefined) {
    const sinRed =
      !!error && typeof error === "object" && (error as { request?: unknown }).request !== undefined;
    return {
      resincronizar: false,
      mensaje: sinRed
        ? "No hay conexión con el servidor. Probá de nuevo en unos segundos."
        : "No se pudo actualizar el pedido.",
    };
  }
  return { status, resincronizar: false, mensaje: detalle ?? "No se pudo actualizar el pedido." };
}
