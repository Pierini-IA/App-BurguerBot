/**
 * Lógica pura del alta manual de pedidos desde el panel (mostrador y admin): precio vigente,
 * total estimado y armado del cuerpo de `POST /api/local/pedido`.
 *
 * El total que se muestra es una estimación: el servidor recalcula todo (promo vigente al
 * momento de guardar, extras y envío del local) y ese es el que vale.
 */

import type { ExtraMenu, ProductoMenu } from "@/lib/api/menu";
import type { NuevoPedidoRequest } from "@/lib/api/pedidos";

export interface LineaPedido {
  /** Clave local de la línea (el mismo producto puede ir en dos líneas con distintos extras). */
  clave: string;
  producto: ProductoMenu;
  cantidad: number;
  extrasIds: number[];
}

export interface DatosNuevoPedido {
  requestId: string;
  lineas: LineaPedido[];
  modalidad: "RETIRAR" | "DELIVERY";
  direccion: string;
  medioPago: string;
  nombre: string;
  telefono: string;
}

/** Nombre que se guarda cuando el mostrador no carga uno. */
export const NOMBRE_MOSTRADOR = "Cliente de mostrador";

/**
 * Prefijo del teléfono de relleno: el backend exige cliente con teléfono, y un pedido de
 * mostrador puede no tenerlo. Ese teléfono no se muestra (ver `telefonoVisible`).
 */
const PREFIJO_TEL_MOSTRADOR = "mostrador";

export const MEDIOS_PAGO: Array<{ valor: string; etiqueta: string }> = [
  { valor: "EFECTIVO", etiqueta: "Efectivo" },
  { valor: "TRANSFERENCIA", etiqueta: "Transferencia" },
  { valor: "TARJETA_DEBITO", etiqueta: "Tarjeta de débito" },
  { valor: "TARJETA_CREDITO", etiqueta: "Tarjeta de crédito" },
  { valor: "QR", etiqueta: "QR" },
];

/** Mercado Pago (ADR-021): se ofrece solo si el local lo tiene conectado y activo. */
export const MEDIO_MERCADO_PAGO = { valor: "MERCADO_PAGO", etiqueta: "Mercado Pago (link de pago)" };

/** Medios del alta manual: los de siempre, más Mercado Pago si el local puede cobrar con él. */
export function mediosPagoDisponibles(conMercadoPago: boolean): Array<{ valor: string; etiqueta: string }> {
  return conMercadoPago ? [...MEDIOS_PAGO, MEDIO_MERCADO_PAGO] : MEDIOS_PAGO;
}

/** `null` si el teléfono es el de relleno de un pedido de mostrador. */
export function telefonoVisible(telefono?: string | null): string | null {
  if (!telefono) return null;
  return telefono.toLowerCase().startsWith(PREFIJO_TEL_MOSTRADOR) ? null : telefono;
}

const DIAS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

/** Día (en inglés, como el backend) y minuto del día en hora argentina. */
function ahoraArgentina(ahora: Date): { dia: string; minuto: number } {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Argentina/Buenos_Aires",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const valor = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  const dia = valor("weekday").toUpperCase();
  const minuto = Number(valor("hour")) * 60 + Number(valor("minute"));
  return { dia: DIAS.includes(dia) ? dia : DIAS[ahora.getDay()], minuto };
}

function aMinutos(hora?: string | null): number | null {
  if (!hora) return null;
  const [h, m] = hora.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

/** ¿La promo del producto está vigente ahora? Replica `PromocionService.esPromocionActiva`. */
export function promoVigente(producto: ProductoMenu, ahora: Date = new Date()): boolean {
  if (!producto.tienePromocion || producto.precioPromocion == null) return false;
  const { dia, minuto } = ahoraArgentina(ahora);
  const dias = (producto.promocion?.diasPromocion ?? "")
    .replace(/[[\]"]/g, "")
    .split(",")
    .map((d) => d.trim().toUpperCase())
    .filter(Boolean);
  if (dias.length > 0 && !dias.includes(dia)) return false;
  const inicio = aMinutos(producto.promocion?.horaInicio);
  const fin = aMinutos(producto.promocion?.horaFin);
  if (inicio == null || fin == null) return true;
  return minuto >= inicio && minuto <= fin;
}

export function precioVigente(producto: ProductoMenu, ahora: Date = new Date()): number {
  return promoVigente(producto, ahora) ? Number(producto.precioPromocion) : Number(producto.precio ?? 0);
}

/** Extras que el servidor acepta para el producto (los inactivos los rechaza). */
export function extrasActivos(producto: ProductoMenu): ExtraMenu[] {
  return (producto.extrasDisponibles ?? []).filter((e) => e.activo !== false);
}

export function subtotalLinea(linea: LineaPedido, ahora: Date = new Date()): number {
  const extras = extrasActivos(linea.producto)
    .filter((e) => linea.extrasIds.includes(e.id))
    .reduce((s, e) => s + Number(e.precioAdicional ?? 0), 0);
  return (precioVigente(linea.producto, ahora) + extras) * linea.cantidad;
}

/**
 * Total estimado. `costoEnvio` sale del menú público; es `null` si el menú no lo trae (o no
 * cargó): en ese caso se informa aparte que el servidor lo suma.
 */
export function totalEstimado(
  lineas: LineaPedido[],
  modalidad: "RETIRAR" | "DELIVERY",
  costoEnvio: number | null,
  ahora: Date = new Date()
): { subtotal: number; envio: number | null; total: number } {
  const subtotal = lineas.reduce((s, l) => s + subtotalLinea(l, ahora), 0);
  const envio = modalidad === "DELIVERY" ? costoEnvio : 0;
  return { subtotal, envio, total: subtotal + (envio ?? 0) };
}

/** Lo que falta para poder confirmar; `null` si está todo. */
export function validarNuevoPedido(d: DatosNuevoPedido): string | null {
  if (d.lineas.length === 0) return "Agregá al menos un producto.";
  if (d.modalidad === "DELIVERY" && !d.direccion.trim()) return "Cargá la dirección de entrega.";
  if (!d.medioPago) return "Elegí el medio de pago.";
  return null;
}

/**
 * Cuerpo para el backend. Nombre y teléfono son opcionales en el mostrador, pero el DTO los
 * exige: sin teléfono se usa uno de relleno (compartido si tampoco hay nombre, propio del
 * pedido si hay nombre, así el nombre cargado no se pisa con el del cliente compartido).
 */
export function armarPedido(d: DatosNuevoPedido): NuevoPedidoRequest {
  const nombre = d.nombre.trim();
  const telefono = d.telefono.trim();
  const telefonoFinal = telefono
    ? telefono
    : nombre
      ? `${PREFIJO_TEL_MOSTRADOR}-${d.requestId.replace(/-/g, "").slice(0, 10)}`
      : PREFIJO_TEL_MOSTRADOR;

  return {
    requestId: d.requestId,
    cliente: { nombre: nombre || NOMBRE_MOSTRADOR, telefono: telefonoFinal },
    modalidad: d.modalidad,
    direccionEnvio: d.modalidad === "DELIVERY" ? d.direccion.trim() : undefined,
    medioPago: d.medioPago,
    items: d.lineas.map((l) => ({
      productoId: l.producto.id,
      cantidad: l.cantidad,
      extrasIds: l.extrasIds.filter((id) => extrasActivos(l.producto).some((e) => e.id === id)),
    })),
  };
}

/** `requestId` nuevo (uno por intento de alta: reintentar el mismo envío no duplica). */
export function nuevoRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `panel-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
