"use client";

import { Modalidad, type Pedido } from "@/types/api";
import { nombreCanal, nombreEstado } from "@/lib/pedidos/flujo";
import { useFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import { precioAR, horaCorta, ETIQUETA_MODALIDAD, textoHoraProgramada } from "@/lib/pedidos/formato";
import { extrasDeItem, subtotalItem } from "@/lib/cocina/items";
import { telefonoVisible } from "@/lib/pedidos/nuevo-pedido";

interface TicketComandaProps {
  pedido: Pedido;
  nombreLocal?: string | null;
  /** Marca visual de reimpresión. */
  reimpresion?: boolean;
}

const LINEA = "--------------------------------";

/**
 * Comanda para impresión térmica (~80 mm). Blanco y negro, monoespaciada,
 * con los extras de cada item y su precio (ADR-007: los extras se cobran).
 *
 * Solo se ve al imprimir (ver regla `.comanda-print` en `globals.css`).
 */
export function TicketComanda({ pedido, nombreLocal, reimpresion }: TicketComandaProps) {
  // Nombre del estado y canal del pedido como los ve el local (ADR-017).
  const flujo = useFlujoEstados();
  const canal = nombreCanal(pedido);
  return (
    <div
      className="comanda-print bg-white p-2 text-black"
      style={{ fontFamily: '"Courier New", "DejaVu Sans Mono", monospace', fontSize: 12.5, lineHeight: 1.45, width: "80mm" }}
    >
      <div className="mb-1 text-center">
        <div className="text-[15px] font-bold uppercase">{nombreLocal ?? "Comanda"}</div>
        <div>Comanda de pedido</div>
      </div>

      <div>{LINEA}</div>

      <div className="flex justify-between text-sm font-bold">
        <span>PEDIDO #{pedido.id}</span>
        <span>{horaCorta(pedido.horaPedido)}</span>
      </div>
      {textoHoraProgramada(pedido) && (
        <div className="my-0.5 border border-black text-center text-sm font-bold uppercase">
          {textoHoraProgramada(pedido)}
        </div>
      )}
      <div className="flex justify-between">
        <span>{ETIQUETA_MODALIDAD[pedido.modalidad]}</span>
        {canal && <span>{canal}</span>}
      </div>
      <div>Estado: {nombreEstado(flujo, pedido.estado)}</div>
      {pedido.cliente?.nombre && <div>Cliente: {pedido.cliente.nombre}</div>}
      {telefonoVisible(pedido.cliente?.telefono) && <div>Tel: {pedido.cliente?.telefono}</div>}
      {pedido.modalidad === Modalidad.DELIVERY && pedido.direccionEnvio && <div>Dirección: {pedido.direccionEnvio}</div>}

      <div>{LINEA}</div>

      {pedido.items?.map((item) => {
        const subtotal = subtotalItem(item);
        return (
          <div key={item.id} className="mb-1">
            <div className="flex justify-between gap-2">
              <span>
                {item.cantidad} x {item.producto?.nombre ?? "Producto"}
              </span>
              {subtotal != null && <span>{precioAR.format(subtotal)}</span>}
            </div>
            {extrasDeItem(item).map((e) => (
              <div key={e.nombre} className="flex justify-between gap-2 pl-4">
                <span>+ {e.nombre}</span>
                {e.precio != null && e.precio > 0 && <span>({precioAR.format(e.precio)} c/u)</span>}
              </div>
            ))}
            {item.observaciones && (
              <div className="ml-4 border-l-2 border-black pl-1.5">Nota: {item.observaciones}</div>
            )}
          </div>
        );
      })}

      <div>{LINEA}</div>

      {Number(pedido.costoEnvio ?? 0) > 0 && (
        <div className="flex justify-between">
          <span>Envío</span>
          <span>{precioAR.format(Number(pedido.costoEnvio))}</span>
        </div>
      )}
      <div className="flex justify-between text-sm font-bold">
        <span>TOTAL</span>
        <span>{precioAR.format(pedido.total ?? 0)}</span>
      </div>
      {pedido.medioPago && <div>Pago: {pedido.medioPago.replace("_", " ").toLowerCase()}</div>}

      <div>{LINEA}</div>

      <div className="mt-1 text-center">
        {reimpresion && <div className="font-bold">** REIMPRESIÓN **</div>}
        <div>¡Gracias por tu compra!</div>
      </div>
    </div>
  );
}
