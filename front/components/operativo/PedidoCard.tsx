"use client";

import { Bike, Clock, Loader2, MessageCircle, Printer, Store } from "lucide-react";
import { EstadoPedido, Modalidad, type Pedido } from "@/types/api";
import type { FlujoEstados } from "@/types/estados";
import type { Rol } from "@/types/usuario";
import { accionesDisponibles, puedeImprimir, type AccionPedido, type TonoAccion } from "@/lib/cocina/acciones";
import { extrasDeItem } from "@/lib/cocina/items";
import { ETIQUETA_NIVEL, minutosDesde, nivelPorEdad, tiempoTranscurrido, type NivelDemora } from "@/lib/cocina/tiempo";
import { cantidadItems, etiquetaModalidad, precioAR, textoHoraProgramada } from "@/lib/pedidos/formato";
import { NotaItem } from "@/components/pedidos/nota-item";
import { PagoMercadoPagoBadge } from "@/components/pedidos/pago-mercado-pago";
import { nombreCanal } from "@/lib/pedidos/flujo";
import { cn } from "@/lib/utils";

/** Colores del tiempo y del borde por nivel de demora (AA en claro y en oscuro). */
const NIVEL: Record<NivelDemora, { texto: string; borde: string }> = {
  fresco: { texto: "text-foreground", borde: "border-l-muted-foreground/50" },
  medio: { texto: "text-amber-800 dark:text-amber-300", borde: "border-l-amber-500" },
  demora: { texto: "text-orange-700 dark:text-orange-300", borde: "border-l-orange-500" },
  critico: { texto: "text-red-700 dark:text-red-300", borde: "border-l-red-600 dark:border-l-red-400" },
};

const BOTON_BASE =
  "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-4 text-lg font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:size-5";

const BOTON_TONO: Record<TonoAccion | "neutro", string> = {
  primaria: "bg-primary text-primary-foreground hover:bg-primary/85",
  secundaria: "border-2 border-foreground/70 bg-card text-foreground hover:bg-muted",
  peligro: "border-2 border-destructive bg-card text-destructive hover:bg-destructive/10",
  neutro: "border-2 border-border bg-card text-foreground hover:bg-muted",
};

interface PedidoCardProps {
  pedido: Pedido;
  rol: Rol | undefined;
  /** Flujo del local (ADR-017); sin él, la plantilla Clásico. */
  flujo?: FlujoEstados;
  ahoraMs: number;
  /** Cocina destaca los items; mostrador, cliente, total e impresión. */
  variante: "cocina" | "mostrador";
  procesando: boolean;
  recienLlegado: boolean;
  onAccion: (pedido: Pedido, accion: AccionPedido) => void;
  onImprimir?: (pedido: Pedido) => void;
}

export function PedidoCard({
  pedido,
  rol,
  flujo,
  ahoraMs,
  variante,
  procesando,
  recienLlegado,
  onAccion,
  onImprimir,
}: PedidoCardProps) {
  const minutos = minutosDesde(pedido.horaPedido, ahoraMs);
  const terminado = pedido.estado === EstadoPedido.LISTO || pedido.estado === EstadoPedido.EN_CAMINO;
  const nivel: NivelDemora = terminado ? "fresco" : nivelPorEdad(minutos);
  const acciones = accionesDisponibles(rol, pedido.estado, pedido.modalidad, flujo);
  const canal = nombreCanal(pedido);
  const imprimir = variante === "mostrador" && onImprimir && puedeImprimir(rol);
  const esDelivery = pedido.modalidad === Modalidad.DELIVERY;
  const cocina = variante === "cocina";
  const minEnteros = Math.floor(minutos);
  const programado = textoHoraProgramada(pedido);

  return (
    <article
      data-testid={`pedido-${pedido.id}`}
      aria-labelledby={`pedido-${pedido.id}-titulo`}
      className={cn(
        "flex flex-col rounded-2xl border border-l-8 bg-card text-card-foreground shadow-sm",
        NIVEL[nivel].borde,
        recienLlegado && "ring-4 ring-primary motion-safe:animate-pulse"
      )}
    >
      {/* Encabezado: número y tiempo, lo que se lee a distancia */}
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <h3 id={`pedido-${pedido.id}-titulo`} className="font-condensed text-4xl leading-none font-bold tabular-nums">
          #{pedido.id}
        </h3>
        <div className="text-right">
          <span
            role="timer"
            aria-label={`${minEnteros} ${minEnteros === 1 ? "minuto" : "minutos"} desde que entró, ${ETIQUETA_NIVEL[nivel]}`}
            className={cn("font-condensed text-4xl leading-none font-bold tabular-nums", NIVEL[nivel].texto)}
          >
            {tiempoTranscurrido(pedido.horaPedido, ahoraMs)}
          </span>
          {nivel === "critico" && (
            <span className="mt-1 block text-xs font-bold tracking-wide text-red-700 uppercase dark:text-red-300">
              Demorado
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 pt-2 text-sm">
        {programado && (
          <span
            data-testid="hora-programada"
            className="inline-flex items-center gap-1.5 rounded-md border-2 border-foreground/70 px-2 py-0.5 font-bold"
          >
            <Clock className="size-4" aria-hidden="true" />
            {programado}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 font-semibold">
          {esDelivery ? <Bike className="size-4" aria-hidden="true" /> : <Store className="size-4" aria-hidden="true" />}
          {etiquetaModalidad(pedido)}
        </span>
        {canal && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-100 px-2 py-1 font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            <MessageCircle className="size-4" aria-hidden="true" />
            {canal}
          </span>
        )}
        {/* Mercado Pago (ADR-021): el mostrador ve si ya está cobrado antes de entregar. */}
        {!cocina && <PagoMercadoPagoBadge pedido={pedido} />}
        {/* Una comanda del salón se identifica por la mesa: el cliente es el genérico del local. */}
        {pedido.cliente?.nombre && pedido.modalidad !== Modalidad.SALON && (
          <span className="font-medium">{pedido.cliente.nombre}</span>
        )}
      </div>

      {esDelivery && pedido.direccionEnvio && (
        <p className="px-4 pt-1 text-sm text-muted-foreground">{pedido.direccionEnvio}</p>
      )}

      {/* Items con extras y notas */}
      <div className="mx-4 mt-3 border-t-2 border-dashed border-border" aria-hidden="true" />
      <ul className={cn("space-y-2.5 px-4 py-3", cocina ? "text-lg" : "text-base")} aria-label="Items">
        {pedido.items?.length ? (
          pedido.items.map((item) => {
            const extras = extrasDeItem(item);
            return (
              <li key={item.id}>
                <div className="flex items-baseline gap-2.5">
                  <span className="min-w-7 font-condensed text-2xl leading-none font-bold tabular-nums">
                    {item.cantidad}×
                  </span>
                  <span className="leading-snug font-medium">{item.producto?.nombre ?? "Producto"}</span>
                </div>
                {extras.length > 0 && (
                  <ul className="mt-1 flex flex-wrap gap-1.5 pl-9" aria-label="Extras">
                    {extras.map((e) => (
                      <li
                        key={e.nombre}
                        className="rounded-md border border-primary/60 bg-accent px-2 py-0.5 text-sm font-semibold text-accent-foreground"
                      >
                        + {e.nombre}
                      </li>
                    ))}
                  </ul>
                )}
                {item.observaciones && <NotaItem texto={item.observaciones} grande className="mt-1 ml-9" />}
              </li>
            );
          })
        ) : (
          <li className="text-sm text-muted-foreground">Sin items cargados.</li>
        )}
      </ul>

      {!cocina && Number(pedido.costoEnvio ?? 0) > 0 && (
        <p className="flex items-baseline justify-between px-4 pb-1 text-sm text-muted-foreground">
          <span>Envío</span>
          <span className="tabular-nums">{precioAR.format(Number(pedido.costoEnvio))}</span>
        </p>
      )}
      {!cocina && (
        <p className="flex items-baseline justify-between px-4 pb-3 text-sm text-muted-foreground">
          <span>
            {cantidadItems(pedido)} ítem{cantidadItems(pedido) !== 1 ? "s" : ""}
          </span>
          <span className="text-xl font-bold text-foreground tabular-nums">{precioAR.format(pedido.total ?? 0)}</span>
        </p>
      )}

      {(acciones.length > 0 || imprimir) && (
        <div className="mt-auto grid gap-2 border-t px-3 py-3">
          {acciones.map((a) => (
            <button
              key={a.accion}
              type="button"
              disabled={procesando}
              aria-busy={procesando || undefined}
              aria-label={`${a.label} (pedido #${pedido.id})`}
              onClick={() => onAccion(pedido, a)}
              className={cn(BOTON_BASE, BOTON_TONO[a.tono])}
            >
              {procesando && a.tono === "primaria" && <Loader2 className="animate-spin" aria-hidden="true" />}
              {a.label}
            </button>
          ))}
          {imprimir && (
            <button
              type="button"
              aria-label={`Imprimir comanda (pedido #${pedido.id})`}
              onClick={() => onImprimir(pedido)}
              className={cn(BOTON_BASE, BOTON_TONO.neutro)}
            >
              <Printer aria-hidden="true" />
              Imprimir
            </button>
          )}
        </div>
      )}
    </article>
  );
}
