"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Bike, Check, ChevronDown, Copy, Minus, Plus, RefreshCw, Search, Store, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { menuApi, type MenuLocal, type ProductoMenu } from "@/lib/api/menu";
import { pedidosApi } from "@/lib/api/pedidos";
import { mercadoPagoApi } from "@/lib/api/mercado-pago";
import { PagoMercadoPagoBadge, esMercadoPago } from "@/components/pedidos/pago-mercado-pago";
import { getErrorMessage } from "@/lib/api/axios";
import { precioAR } from "@/lib/pedidos/formato";
import {
  armarPedido,
  extrasActivos,
  MEDIO_MERCADO_PAGO,
  mediosPagoDisponibles,
  nuevoRequestId,
  precioVigente,
  promoVigente,
  subtotalLinea,
  totalEstimado,
  validarNuevoPedido,
  type LineaPedido,
} from "@/lib/pedidos/nuevo-pedido";
import type { Pedido } from "@/types/api";
import { cn } from "@/lib/utils";

type ModalidadAlta = "RETIRAR" | "DELIVERY";

interface NuevoPedidoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  telefonoLocal: string | null;
  /** Se llama con el pedido que devolvió el servidor. El tablero igual lo recibe por WebSocket. */
  onCreado?: (pedido: Pedido) => void;
}

/** Pedido recién cargado con Mercado Pago: el diálogo queda abierto mostrando el link. */
interface CobroMercadoPago {
  pedido: Pedido;
  link: string | null;
}

/**
 * Alta manual de un pedido desde el panel (mostrador o admin): productos del menú con
 * cantidad y extras, modalidad, medio de pago y cliente (opcional). El total es estimado;
 * el servidor lo recalcula. Al crearse, el pedido entra a cocina y mostrador por WebSocket.
 *
 * Mercado Pago (ADR-021) se ofrece solo si el local lo tiene conectado y activo. Con ese
 * medio, el servidor genera el link de pago al crear el pedido y el diálogo lo muestra para
 * copiarlo y pasárselo al cliente; el cobro queda pendiente hasta que llega el webhook.
 */
export function NuevoPedidoDialog({ open, onOpenChange, telefonoLocal, onCreado }: NuevoPedidoDialogProps) {

  const [menu, setMenu] = useState<MenuLocal | null>(null);
  const [errorMenu, setErrorMenu] = useState<string | null>(null);
  const [costoEnvio, setCostoEnvio] = useState<number | null>(null);
  const [busqueda, setBusqueda] = useState("");

  const [requestId, setRequestId] = useState(nuevoRequestId);
  const [lineas, setLineas] = useState<LineaPedido[]>([]);
  const [modalidad, setModalidad] = useState<ModalidadAlta>("RETIRAR");
  const [direccion, setDireccion] = useState("");
  const [medioPago, setMedioPago] = useState("EFECTIVO");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** Línea con la lista de extras desplegada (una a la vez, así el formulario entra en pantalla). */
  const [extrasAbiertos, setExtrasAbiertos] = useState<string | null>(null);
  /** El local puede cobrar con Mercado Pago (conectado y activo). Ante la duda, no. */
  const [conMercadoPago, setConMercadoPago] = useState(false);
  const [cobro, setCobro] = useState<CobroMercadoPago | null>(null);

  // Menú y costo de envío cada vez que se abre: refleja agotados recientes.
  useEffect(() => {
    if (!open || !telefonoLocal) return;
    const ctrl = new AbortController();
    setErrorMenu(null);
    menuApi
      .get(telefonoLocal, { signal: ctrl.signal })
      .then((m) => {
        setMenu(m);
        setCostoEnvio(m.costoEnvio ?? null);
        const permitidas = m.modalidadesPermitidas ?? [];
        setModalidad((actual) =>
          permitidas.includes(actual) ? actual : permitidas.includes("RETIRAR") ? "RETIRAR" : "DELIVERY"
        );
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setErrorMenu(getErrorMessage(e));
      });
    // Si no se puede saber (error, sin permiso), Mercado Pago no se ofrece.
    mercadoPagoApi
      .disponible(telefonoLocal, { signal: ctrl.signal })
      .catch(() => false)
      .then((activo) => {
        if (ctrl.signal.aborted) return;
        setConMercadoPago(activo);
        if (!activo) setMedioPago((m) => (m === MEDIO_MERCADO_PAGO.valor ? "EFECTIVO" : m));
      });
    return () => ctrl.abort();
  }, [open, telefonoLocal]);

  const medios = mediosPagoDisponibles(conMercadoPago);

  const permitidas = menu?.modalidadesPermitidas ?? [];

  const categorias = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (menu?.categorias ?? [])
      .map((c) => ({
        ...c,
        productos: c.productos.filter(
          (p) =>
            !p.esExtra &&
            p.disponible !== false &&
            p.estaAgotado !== true &&
            (!q || p.nombre.toLowerCase().includes(q))
        ),
      }))
      .filter((c) => c.productos.length > 0);
  }, [menu, busqueda]);

  const { subtotal, envio, total } = totalEstimado(lineas, modalidad, costoEnvio);

  const reiniciar = () => {
    setRequestId(nuevoRequestId());
    setLineas([]);
    setDireccion("");
    setMedioPago("EFECTIVO");
    setNombre("");
    setTelefono("");
    setExtrasAbiertos(null);
    setBusqueda("");
    setErrorForm(null);
  };

  const agregar = (producto: ProductoMenu) => {
    const obligatorios = extrasActivos(producto)
      .filter((e) => e.esObligatorio)
      .map((e) => e.id);
    // Sin extras elegidos todavía: si ya hay una línea igual, se suma una unidad.
    const igual = lineas.find(
      (l) =>
        l.producto.id === producto.id &&
        l.extrasIds.length === obligatorios.length &&
        l.extrasIds.every((id) => obligatorios.includes(id))
    );
    if (igual) {
      setLineas((ls) => ls.map((l) => (l.clave === igual.clave ? { ...l, cantidad: l.cantidad + 1 } : l)));
    } else {
      const clave = nuevoRequestId();
      setLineas((ls) => [...ls, { clave, producto, cantidad: 1, extrasIds: obligatorios }]);
      // Recién agregado: queda a mano para elegir extras.
      if (extrasActivos(producto).length > 0) setExtrasAbiertos(clave);
    }
    setErrorForm(null);
  };

  const cambiarCantidad = (clave: string, delta: number) =>
    setLineas((ls) =>
      ls.flatMap((l) => {
        if (l.clave !== clave) return [l];
        const cantidad = l.cantidad + delta;
        return cantidad < 1 ? [] : [{ ...l, cantidad }];
      })
    );

  const alternarExtra = (clave: string, extraId: number, marcado: boolean) =>
    setLineas((ls) =>
      ls.map((l) =>
        l.clave !== clave
          ? l
          : {
              ...l,
              extrasIds: marcado ? [...l.extrasIds, extraId] : l.extrasIds.filter((id) => id !== extraId),
            }
      )
    );

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    const datos = { requestId, lineas, modalidad, direccion, medioPago, nombre, telefono };
    const falta = validarNuevoPedido(datos);
    if (falta) {
      setErrorForm(falta);
      if (modalidad === "DELIVERY" && !direccion.trim()) document.getElementById("np-direccion")?.focus();
      return;
    }
    setEnviando(true);
    setErrorForm(null);
    try {
      // El mismo requestId hasta que sale bien: reintentar tras un error de red no duplica.
      const pedido = await pedidosApi.crear(armarPedido(datos), telefonoLocal);
      toast.success(
        `Pedido #${pedido.id} cargado${pedido.total != null ? ` · ${precioAR.format(Number(pedido.total))}` : ""}`
      );
      onCreado?.(pedido);
      reiniciar();
      if (esMercadoPago(pedido)) {
        // Queda abierto con el link, para pasárselo al cliente.
        setCobro({ pedido, link: pedido.linkPago ?? null });
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      setErrorForm(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  const cambiarAbierto = (o: boolean) => {
    if (enviando) return;
    if (!o) setCobro(null);
    onOpenChange(o);
  };

  if (cobro) {
    return (
      <Dialog open={open} onOpenChange={cambiarAbierto}>
        <DialogContent className="gap-0 p-0 sm:max-w-lg">
          <CobroMercadoPagoPanel
            cobro={cobro}
            telefonoLocal={telefonoLocal}
            onLink={(link) => setCobro((c) => (c ? { ...c, link } : c))}
            onCerrar={() => cambiarAbierto(false)}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={cambiarAbierto}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <form onSubmit={confirmar} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="flex-none border-b border-border px-6 pt-5 pb-3">
            <DialogTitle className="font-condensed text-2xl tracking-wide">Nuevo pedido</DialogTitle>
            <DialogDescription>
              Cargalo a mano: entra a cocina y al mostrador apenas lo confirmás.
            </DialogDescription>
          </DialogHeader>

          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:overflow-hidden">
            {/* Menú */}
            <section aria-labelledby="np-menu" className="border-b border-border px-6 py-4 lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
              <h3 id="np-menu" className="mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
                Menú
              </h3>
              <div className="relative mb-3">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  aria-label="Buscar producto"
                  placeholder="Buscar producto"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="pl-8"
                />
              </div>

              {errorMenu ? (
                <p role="alert" className="text-sm text-destructive">
                  No pudimos traer el menú: {errorMenu}
                </p>
              ) : !menu ? (
                <p className="text-sm text-muted-foreground">Cargando menú…</p>
              ) : categorias.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {busqueda ? "Ningún producto coincide con la búsqueda." : "No hay productos disponibles."}
                </p>
              ) : (
                <div className="flex flex-col gap-4">
                  {categorias.map((c) => (
                    <div key={`${c.id ?? "otros"}-${c.nombre}`}>
                      <p className="mb-1.5 text-sm font-semibold">{c.nombre}</p>
                      <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                        {c.productos.map((p) => {
                          const promo = promoVigente(p);
                          return (
                            <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{p.nombre}</p>
                                <p className="text-xs text-muted-foreground tabular-nums">
                                  {promo ? (
                                    <>
                                      <span className="text-foreground">{precioAR.format(precioVigente(p))}</span>{" "}
                                      <s>{precioAR.format(Number(p.precio))}</s>{" "}
                                      <span className="font-medium text-brand-ink">promo</span>
                                    </>
                                  ) : (
                                    precioAR.format(Number(p.precio))
                                  )}
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                aria-label={`Agregar ${p.nombre}`}
                                onClick={() => agregar(p)}
                              >
                                <Plus aria-hidden="true" />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Pedido */}
            <section aria-labelledby="np-pedido" className="flex flex-col gap-5 px-6 py-4 lg:min-h-0 lg:overflow-y-auto">
              <div>
                <h3 id="np-pedido" className="mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
                  Pedido
                </h3>
                {lineas.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
                    Todavía no agregaste productos.
                  </p>
                ) : (
                  <ul aria-label="Productos del pedido" className="flex flex-col gap-2">
                    {lineas.map((l) => {
                      const extras = extrasActivos(l.producto);
                      return (
                        <li key={l.clave} className="rounded-md border border-border px-3 py-2">
                          <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 truncate text-sm font-medium">{l.producto.nombre}</p>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Quitar una unidad de ${l.producto.nombre}`}
                                onClick={() => cambiarCantidad(l.clave, -1)}
                              >
                                {l.cantidad === 1 ? <Trash2 aria-hidden="true" /> : <Minus aria-hidden="true" />}
                              </Button>
                              <span
                                className="w-6 text-center font-mono text-sm tabular-nums"
                                aria-label={`Cantidad de ${l.producto.nombre}`}
                              >
                                {l.cantidad}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Sumar una unidad de ${l.producto.nombre}`}
                                onClick={() => cambiarCantidad(l.clave, 1)}
                              >
                                <Plus aria-hidden="true" />
                              </Button>
                            </div>
                            <p className="w-20 text-right font-mono text-sm tabular-nums">
                              {precioAR.format(subtotalLinea(l))}
                            </p>
                          </div>
                          {extras.length > 0 && (
                            <button
                              type="button"
                              aria-expanded={extrasAbiertos === l.clave}
                              aria-controls={`np-extras-${l.clave}`}
                              onClick={() => setExtrasAbiertos((a) => (a === l.clave ? null : l.clave))}
                              className="mt-1 flex w-full items-center gap-1.5 rounded-sm py-1 text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                              <ChevronDown
                                aria-hidden="true"
                                className={cn("size-3.5 shrink-0 transition-transform", extrasAbiertos === l.clave && "rotate-180")}
                              />
                              <span className="shrink-0 font-medium text-foreground">
                                Extras{l.extrasIds.length > 0 ? ` (${l.extrasIds.length})` : ""}
                              </span>
                              <span className="truncate">
                                {l.extrasIds.length > 0
                                  ? extras
                                      .filter((e) => l.extrasIds.includes(e.id))
                                      .map((e) => e.nombre)
                                      .join(", ")
                                  : "sin extras"}
                              </span>
                            </button>
                          )}
                          {extras.length > 0 && extrasAbiertos === l.clave && (
                            <fieldset id={`np-extras-${l.clave}`} className="mt-1 border-t border-border pt-2">
                              <legend className="sr-only">Extras de {l.producto.nombre}</legend>
                              <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                                {extras.map((ex) => {
                                  const id = `np-${l.clave}-${ex.id}`;
                                  return (
                                    <label key={ex.id} htmlFor={id} className="flex min-h-7 items-center gap-2 text-xs">
                                      <Checkbox
                                        id={id}
                                        checked={l.extrasIds.includes(ex.id)}
                                        disabled={!!ex.esObligatorio}
                                        onCheckedChange={(v) => alternarExtra(l.clave, ex.id, v === true)}
                                      />
                                      <span className="min-w-0 leading-tight">{ex.nombre}</span>
                                      <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                                        +{precioAR.format(Number(ex.precioAdicional ?? 0))}
                                      </span>
                                      {ex.esObligatorio ? <span className="text-muted-foreground">(va siempre)</span> : null}
                                    </label>
                                  );
                                })}
                              </div>
                            </fieldset>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <fieldset>
                <legend className="mb-2 text-sm font-medium">Modalidad</legend>
                {menu && permitidas.length === 0 ? (
                  <p className="text-sm text-destructive">
                    El local no tiene habilitado retiro ni delivery. Activalo en Configuración.
                  </p>
                ) : (
                  <div role="radiogroup" aria-label="Modalidad" className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { valor: "RETIRAR", etiqueta: "Para retirar", icono: Store },
                        { valor: "DELIVERY", etiqueta: "Delivery", icono: Bike },
                      ] as const
                    ).map(({ valor, etiqueta, icono: Icono }) => {
                      const habilitada = !menu || permitidas.includes(valor);
                      const activa = modalidad === valor;
                      return (
                        <button
                          key={valor}
                          type="button"
                          role="radio"
                          aria-checked={activa}
                          disabled={!habilitada}
                          onClick={() => {
                            setModalidad(valor);
                            setErrorForm(null);
                          }}
                          className={cn(
                            "flex h-11 items-center justify-center gap-2 rounded-md border text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40",
                            activa
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border text-muted-foreground hover:bg-muted"
                          )}
                        >
                          <Icono className="size-4" aria-hidden="true" />
                          {etiqueta}
                        </button>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              {modalidad === "DELIVERY" && (
                <Field>
                  <FieldLabel htmlFor="np-direccion">Dirección de entrega</FieldLabel>
                  <Input
                    id="np-direccion"
                    value={direccion}
                    onChange={(e) => {
                      setDireccion(e.target.value);
                      setErrorForm(null);
                    }}
                    placeholder="Calle, número, piso"
                    autoComplete="off"
                    maxLength={250}
                  />
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="np-medio">Medio de pago</FieldLabel>
                <NativeSelect
                  id="np-medio"
                  value={medioPago}
                  onChange={(e) => setMedioPago(e.target.value)}
                  aria-describedby={medioPago === MEDIO_MERCADO_PAGO.valor ? "np-medio-mp" : undefined}
                >
                  {medios.map((m) => (
                    <option key={m.valor} value={m.valor}>
                      {m.etiqueta}
                    </option>
                  ))}
                </NativeSelect>
                {medioPago === MEDIO_MERCADO_PAGO.valor ? (
                  <FieldDescription id="np-medio-mp" className="text-xs">
                    Al confirmar se genera un link de Mercado Pago para pasarle al cliente. El cobro queda pendiente
                    hasta que Mercado Pago avise que se acreditó.
                  </FieldDescription>
                ) : null}
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="np-nombre">Nombre del cliente</FieldLabel>
                  <Input
                    id="np-nombre"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Opcional"
                    autoComplete="off"
                    maxLength={100}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="np-telefono">Teléfono</FieldLabel>
                  <Input
                    id="np-telefono"
                    type="tel"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="Opcional · +54911…"
                    autoComplete="off"
                    maxLength={30}
                  />
                </Field>
              </div>

            </section>
          </div>

          {/* Pie fijo: total estimado y confirmar siempre a la vista, aunque la lista sea larga. */}
          <DialogFooter className="flex-none items-center gap-3 border-t border-border px-6 py-3 sm:justify-between">
            <dl className="flex min-w-0 flex-col text-xs sm:mr-auto">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <dt className="sr-only">Total estimado</dt>
                <dd className="font-condensed text-2xl font-bold tabular-nums" data-testid="np-total">
                  {precioAR.format(total)}
                </dd>
                <dd className="text-muted-foreground tabular-nums">
                  {precioAR.format(subtotal)} en productos
                  {modalidad === "DELIVERY"
                    ? envio == null
                      ? " + envío (lo suma el servidor)"
                      : envio > 0
                        ? ` + ${precioAR.format(envio)} de envío`
                        : " · envío sin costo"
                    : ""}
                </dd>
              </div>
              {errorForm ? (
                <FieldError role="alert" className="text-sm">
                  {errorForm}
                </FieldError>
              ) : (
                <FieldDescription className="text-xs">
                  Total estimado con la promo vigente. El final lo calcula el servidor al guardar.
                </FieldDescription>
              )}
            </dl>
            <div className="flex flex-none gap-2">
              <Button type="button" variant="ghost" onClick={() => cambiarAbierto(false)} disabled={enviando}>
                Cancelar
              </Button>
              <Button type="submit" size="lg" disabled={enviando || !menu || permitidas.length === 0}>
                {enviando ? "Cargando…" : "Confirmar pedido"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Paso final del alta con Mercado Pago: el link para copiar y el aviso de que el cobro queda
 * pendiente hasta el webhook. Si el servidor no pudo crear el link, el pedido ya quedó
 * cargado: se puede reintentar sin duplicar nada (el backend devuelve siempre el mismo link).
 */
function CobroMercadoPagoPanel({
  cobro,
  telefonoLocal,
  onLink,
  onCerrar,
}: {
  cobro: CobroMercadoPago;
  telefonoLocal: string | null;
  onLink: (link: string) => void;
  onCerrar: () => void;
}) {
  const { pedido, link } = cobro;
  const [copiado, setCopiado] = useState(false);
  const [reintentando, setReintentando] = useState(false);
  const [errorLink, setErrorLink] = useState<string | null>(null);

  const copiar = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
      toast.success("Link de pago copiado");
    } catch {
      // Sin permiso de portapapeles: queda seleccionado para copiarlo a mano.
      const campo = document.getElementById("np-link-pago") as HTMLInputElement | null;
      campo?.focus();
      campo?.select();
      toast.error("No se pudo copiar: el link quedó seleccionado para copiarlo a mano");
    }
  };

  const reintentar = async () => {
    setReintentando(true);
    setErrorLink(null);
    try {
      onLink(await pedidosApi.generarLinkPago(pedido.id, telefonoLocal));
    } catch (e) {
      setErrorLink(getErrorMessage(e));
    } finally {
      setReintentando(false);
    }
  };

  return (
    <>
      <DialogHeader className="border-b border-border px-6 pt-5 pb-3">
        <DialogTitle className="font-condensed text-2xl tracking-wide">Nuevo pedido</DialogTitle>
        <DialogDescription>
          Pedido #{pedido.id} cargado
          {pedido.total != null ? ` por ${precioAR.format(Number(pedido.total))}` : ""}. Pasale el link de pago
          al cliente.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-4 px-6 py-5">
        <PagoMercadoPagoBadge pedido={pedido} className="self-start" />

        {link ? (
          <Field>
            <FieldLabel htmlFor="np-link-pago">Link de pago</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                id="np-link-pago"
                readOnly
                value={link}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 font-mono text-[13px]"
              />
              <Button type="button" onClick={() => void copiar()} autoFocus className="shrink-0">
                {copiado ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copiado ? "Link copiado" : "Copiar link de pago"}
              </Button>
            </div>
          </Field>
        ) : (
          <div role="alert" className="flex flex-col gap-3 rounded-md border border-destructive/50 px-3 py-3 text-sm">
            <p>
              <span className="font-medium text-destructive">No se pudo generar el link de pago.</span> El pedido
              quedó cargado igual: probá de nuevo o cobrale con otro medio.
            </p>
            {errorLink ? <p className="text-muted-foreground">{errorLink}</p> : null}
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => void reintentar()}
              disabled={reintentando}
              autoFocus
            >
              <RefreshCw aria-hidden="true" className={cn(reintentando && "animate-spin")} />
              {reintentando ? "Generando…" : "Reintentar link de pago"}
            </Button>
          </div>
        )}

        <p className="text-sm text-muted-foreground">
          El cobro queda <span className="font-medium text-foreground">pendiente</span> hasta que Mercado Pago avise
          que se acreditó; ahí el pedido se marca como pagado solo.
        </p>
      </div>

      <DialogFooter className="border-t border-border px-6 py-3">
        <Button type="button" variant="ghost" onClick={onCerrar}>
          Listo
        </Button>
      </DialogFooter>
    </>
  );
}
