"use client";

import { useState } from "react";
import { Bike, Clock, Copy, Link2, Loader2, MessageCircle, Store, X } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EstadoPedidoBadge } from "@/components/pedidos/estado-pedido-badge";
import { EstadoPedido, MedioPago, Modalidad, type Pedido, type PedidoItem } from "@/types/api";
import type { FlujoEstados } from "@/types/estados";
import { etiquetaModalidad, horaCorta, precioAR, textoHoraProgramada, tiempoRelativo } from "@/lib/pedidos/formato";
import { NotaItem } from "@/components/pedidos/nota-item";
import { PagoMercadoPagoBadge, esMercadoPago } from "@/components/pedidos/pago-mercado-pago";
import { transicionesAdmin, type TransicionAdmin } from "@/lib/pedidos/transiciones";
import { estaSalteada, faseDe, nombreCanal, nombreEstado } from "@/lib/pedidos/flujo";
import { useFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import { cn } from "@/lib/utils";
import { telefonoVisible } from "@/lib/pedidos/nuevo-pedido";
import { pedidosApi } from "@/lib/api/pedidos";
import { getErrorMessage } from "@/lib/api/axios";
import { useLocalOpcional } from "@/lib/context/LocalContext";

const ETIQUETA_MEDIO_PAGO: Record<MedioPago, string> = {
  [MedioPago.EFECTIVO]: "Efectivo",
  [MedioPago.TRANSFERENCIA]: "Transferencia",
  [MedioPago.TARJETA_DEBITO]: "Tarjeta de débito",
  [MedioPago.TARJETA_CREDITO]: "Tarjeta de crédito",
  [MedioPago.QR]: "QR",
  [MedioPago.MERCADO_PAGO]: "Mercado Pago",
};

/** Copia el link de Mercado Pago para reenviárselo al cliente a mano (ADR-021). */
async function copiarLinkPago(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    toast.success("Link de pago copiado");
  } catch {
    toast.error("No se pudo copiar el link");
  }
}

/** Camino real que recorre un pedido según su modalidad. */
const CAMINO: Record<Modalidad, EstadoPedido[]> = {
  [Modalidad.RETIRAR]: [
    EstadoPedido.PENDIENTE,
    EstadoPedido.EN_PREPARACION,
    EstadoPedido.LISTO,
    EstadoPedido.ENTREGADO,
  ],
  [Modalidad.DELIVERY]: [
    EstadoPedido.PENDIENTE,
    EstadoPedido.EN_PREPARACION,
    EstadoPedido.LISTO,
    EstadoPedido.EN_CAMINO,
    EstadoPedido.ENTREGADO,
  ],
  [Modalidad.SALON]: [
    EstadoPedido.PENDIENTE,
    EstadoPedido.EN_PREPARACION,
    EstadoPedido.LISTO,
    EstadoPedido.ENTREGADO,
  ],
};

/** Precio de un extra (el backend manda la entidad completa con `precioAdicional`). */
function precioExtra(e: NonNullable<PedidoItem["extrasSeleccionados"]>[number]): number {
  return Number(e.extra?.precioAdicional ?? 0);
}

/**
 * Subtotal del item: el que calcula el backend; si no, `precioUnitario` × cantidad (el backend
 * lo manda con el precio cobrado, promo incluida); si tampoco, (producto + extras) × cantidad.
 */
export function subtotalItem(item: PedidoItem): number {
  if (item.subtotal != null) return Number(item.subtotal);
  if (item.precioUnitario != null) return Number(item.precioUnitario) * (item.cantidad ?? 0);
  const extras = (item.extrasSeleccionados ?? []).reduce((acc, e) => acc + precioExtra(e), 0);
  return (Number(item.producto?.precio ?? 0) + extras) * (item.cantidad ?? 0);
}

interface PedidoDetalleSheetProps {
  pedido: Pedido | null;
  onClose: () => void;
  /** Ejecuta el cambio de estado; resuelve cuando terminó (bien o mal: el toast lo maneja la página). */
  onCambiarEstado: (pedido: Pedido, hacia: EstadoPedido) => Promise<void>;
}

/** Detalle de un pedido con forma de comanda, y las acciones de estado permitidas para ADMIN. */
export function PedidoDetalleSheet({ pedido, onClose, onCambiarEstado }: PedidoDetalleSheetProps) {
  const [procesando, setProcesando] = useState<EstadoPedido | null>(null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);

  const ejecutar = async (t: TransicionAdmin) => {
    if (!pedido) return;
    setProcesando(t.hacia);
    try {
      await onCambiarEstado(pedido, t.hacia);
    } finally {
      setProcesando(null);
    }
  };

  // Link de Mercado Pago generado desde acá (cuando el alta no pudo crearlo): vale solo para ese pedido.
  const local = useLocalOpcional();
  const [linkGenerado, setLinkGenerado] = useState<{ id: number; link: string } | null>(null);
  const [generandoLink, setGenerandoLink] = useState(false);
  const linkPago =
    pedido?.linkPago ?? (linkGenerado && pedido && linkGenerado.id === pedido.id ? linkGenerado.link : null);

  const generarLink = async (p: Pedido) => {
    setGenerandoLink(true);
    try {
      const link = await pedidosApi.generarLinkPago(p.id, local?.telefonoLocal);
      setLinkGenerado({ id: p.id, link });
      toast.success("Link de pago generado");
    } catch (e) {
      toast.error(`No se pudo generar el link de pago: ${getErrorMessage(e)}`);
    } finally {
      setGenerandoLink(false);
    }
  };

  const flujo = useFlujoEstados();
  const transiciones = pedido ? transicionesAdmin(pedido, flujo) : [];
  const canal = pedido ? nombreCanal(pedido) : null;
  const avances = transiciones.filter((t) => !t.destructiva);
  const cancelar = transiciones.find((t) => t.destructiva);

  return (
    <Sheet open={!!pedido} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        {pedido ? (
          <>
            <SheetHeader className="border-b border-border px-6 pt-6 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <SheetTitle className="text-xl font-semibold tabular-nums">Pedido #{pedido.id}</SheetTitle>
                  <SheetDescription>
                    {horaCorta(pedido.horaPedido)} · {tiempoRelativo(pedido.horaPedido)}
                  </SheetDescription>
                </div>
                <SheetClose asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Cerrar detalle del pedido">
                    <X aria-hidden="true" />
                  </Button>
                </SheetClose>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <EstadoPedidoBadge estado={pedido.estado} flujo={flujo} />
                {textoHoraProgramada(pedido) ? (
                  <span
                    data-testid="detalle-hora-programada"
                    className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-foreground/60 px-2.5 text-xs font-semibold"
                  >
                    <Clock className="size-3.5" aria-hidden="true" />
                    {textoHoraProgramada(pedido)}
                  </span>
                ) : null}
                {canal ? (
                  <span className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border px-2.5 text-xs font-medium">
                    <MessageCircle className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    Por {canal}
                  </span>
                ) : null}
              </div>
            </SheetHeader>

            <div className="px-6 py-4">
              <Recorrido estado={pedido.estado} modalidad={pedido.modalidad} flujo={flujo} />
            </div>

            <section aria-label="Cliente y entrega" className="border-t border-border px-6 py-4 text-sm">
              {pedido.cliente?.nombre ? (
                <p className="font-medium">
                  {pedido.cliente.nombre}
                  {telefonoVisible(pedido.cliente.telefono) ? (
                    <span className="font-normal text-muted-foreground"> · {pedido.cliente.telefono}</span>
                  ) : null}
                </p>
              ) : null}
              <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                {pedido.modalidad === Modalidad.DELIVERY ? (
                  <Bike className="size-4" aria-hidden="true" />
                ) : (
                  <Store className="size-4" aria-hidden="true" />
                )}
                {etiquetaModalidad(pedido)}
              </p>
              {pedido.modalidad === Modalidad.DELIVERY && pedido.direccionEnvio ? (
                <p className="mt-0.5 text-muted-foreground">{pedido.direccionEnvio}</p>
              ) : null}
              {pedido.repartidorNombre ? (
                <p className="mt-0.5 text-muted-foreground">Repartidor: {pedido.repartidorNombre}</p>
              ) : null}
            </section>

            <section aria-label="Ítems del pedido" className="border-t border-dashed border-border px-6 py-4">
              {pedido.items?.length ? (
                <ul className="space-y-3">
                  {pedido.items.map((item) => (
                    <li key={item.id} className="text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="flex gap-2">
                          <span className="min-w-6 font-bold tabular-nums">{item.cantidad}×</span>
                          <span>{item.producto?.nombre ?? "Producto"}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">{precioAR.format(subtotalItem(item))}</span>
                      </div>
                      {item.extrasSeleccionados?.length ? (
                        <ul className="mt-1 space-y-0.5 pl-8 text-xs text-muted-foreground" aria-label="Extras">
                          {item.extrasSeleccionados.map((e, i) => (
                            <li key={e.extra?.id ?? i} className="flex justify-between gap-3">
                              <span>+ {e.extra?.nombre ?? "Extra"}</span>
                              <span className="tabular-nums">+{precioAR.format(precioExtra(e))} c/u</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {item.observaciones ? <NotaItem texto={item.observaciones} className="mt-1 ml-8" /> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sin ítems cargados.</p>
              )}
            </section>

            <section aria-label="Total" className="border-t border-dashed border-border px-6 py-4">
              {Number(pedido.costoEnvio ?? 0) > 0 ? (
                <div className="mb-2 flex items-baseline justify-between text-sm" data-testid="detalle-envio">
                  <span className="text-muted-foreground">Envío</span>
                  <span className="tabular-nums">{precioAR.format(Number(pedido.costoEnvio))}</span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between">
                <span className="font-medium">Total</span>
                <span className="text-xl font-bold tabular-nums" data-testid="detalle-total">
                  {precioAR.format(pedido.total ?? 0)}
                </span>
              </div>
              {esMercadoPago(pedido) ? (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <PagoMercadoPagoBadge pedido={pedido} />
                    {pedido.estadoPago !== "PAGADO" && linkPago ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => void copiarLinkPago(linkPago)}>
                        <Copy aria-hidden="true" />
                        Copiar link de pago
                      </Button>
                    ) : null}
                    {pedido.estadoPago !== "PAGADO" && !linkPago ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={generandoLink}
                        onClick={() => void generarLink(pedido)}
                      >
                        {generandoLink ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
                        {generandoLink ? "Generando link…" : "Generar link de pago"}
                      </Button>
                    ) : null}
                  </div>
                  {pedido.estadoPago !== "PAGADO" ? (
                    <p className="text-xs text-muted-foreground" data-testid="detalle-cobro-pendiente">
                      El cobro queda pendiente hasta que Mercado Pago avise que se acreditó; ahí se marca como
                      pagado solo.
                    </p>
                  ) : null}
                </div>
              ) : pedido.medioPago ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  {ETIQUETA_MEDIO_PAGO[pedido.medioPago]}
                  {pedido.estadoPago === "PAGADO" && " · Pagado"}
                  {pedido.estadoPago === "PENDIENTE" && " · Pago pendiente"}
                </p>
              ) : null}
            </section>

            {transiciones.length > 0 ? (
              <div className="mt-auto flex flex-col gap-2 border-t border-border px-6 py-4">
                {avances.map((t, i) => (
                  <Button
                    key={t.hacia}
                    size="lg"
                    variant={i === 0 ? "default" : "outline"}
                    disabled={procesando !== null}
                    onClick={() => void ejecutar(t)}
                  >
                    {procesando === t.hacia ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                    {t.label}
                  </Button>
                ))}
                {cancelar ? (
                  <Button
                    size="lg"
                    variant="destructive"
                    disabled={procesando !== null}
                    onClick={() => setConfirmarCancelar(true)}
                  >
                    {procesando === EstadoPedido.CANCELADO ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                    {cancelar.label}
                  </Button>
                ) : null}
              </div>
            ) : (
              <p className="mt-auto border-t border-border px-6 py-4 text-sm text-muted-foreground">
                {pedido.estado === EstadoPedido.CANCELADO
                  ? "El pedido está cancelado: no admite más cambios."
                  : pedido.estado === EstadoPedido.ENTREGADO
                    ? "El pedido ya se entregó: no admite más cambios."
                    : "Este pedido no tiene acciones disponibles."}
              </p>
            )}

            <AlertDialog open={confirmarCancelar} onOpenChange={setConfirmarCancelar}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Cancelar el pedido #{pedido.id}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {cancelar?.devuelveStock === false
                      ? "El pedido ya está listo: pasa a Cancelado y el stock de sus ingredientes no se devuelve, porque la comida ya se preparó. Esta acción no se puede deshacer."
                      : "El pedido pasa a Cancelado y se devuelve el stock de sus ingredientes. Esta acción no se puede deshacer."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Volver</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => cancelar && void ejecutar(cancelar)}
                  >
                    Sí, cancelar pedido
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/**
 * Recorrido del pedido por los estados del local (sin los pasos salteados, salvo el actual).
 * Si está cancelado se avisa en vez de mostrar el camino.
 */
function Recorrido({ estado, modalidad, flujo }: { estado: EstadoPedido; modalidad: Modalidad; flujo: FlujoEstados }) {
  if (estado === EstadoPedido.CANCELADO) {
    return (
      <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-foreground">
        Este pedido fue cancelado.
      </p>
    );
  }
  // CONFIRMADO salió del flujo (ADR-015) y solo aparece en datos viejos: se muestra como PENDIENTE.
  const fase = faseDe(estado);
  const pasos = CAMINO[modalidad].filter((p) => p === fase || !estaSalteada(flujo, p));
  const actual = pasos.indexOf(fase);

  return (
    <ol className="flex items-start" aria-label="Recorrido del pedido">
      {pasos.map((paso, i) => {
        const hecho = i < actual;
        const esActual = i === actual;
        const ultimo = i === pasos.length - 1;
        return (
          <li
            key={paso}
            aria-current={esActual ? "step" : undefined}
            className={cn("flex flex-col", ultimo ? "flex-none" : "flex-1")}
          >
            <div className="flex w-full items-center">
              <span
                aria-hidden="true"
                className={cn(
                  "shrink-0 rounded-full",
                  esActual ? "size-3 bg-primary ring-2 ring-brand-ink ring-offset-1 ring-offset-popover" : "size-2.5",
                  hecho ? "bg-primary" : !esActual && "bg-muted-foreground/30"
                )}
              />
              {!ultimo ? (
                <span aria-hidden="true" className={cn("h-0.5 flex-1", hecho ? "bg-primary" : "bg-muted-foreground/20")} />
              ) : null}
            </div>
            <span
              className={cn(
                "mt-1.5 self-start pr-1 text-[11px] leading-tight",
                esActual ? "font-semibold text-foreground" : "text-muted-foreground"
              )}
            >
              {nombreEstado(flujo, paso)}
              {hecho ? <span className="sr-only"> (hecho)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
