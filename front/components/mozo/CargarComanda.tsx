"use client";

import { useEffect, useMemo, useState } from "react";
import { aviso } from "@/lib/salon/aviso";
import {
  ChevronDown,
  Minus,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { menuApi, type MenuLocal, type ProductoMenu } from "@/lib/api/menu";
import { salonApi, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import {
  extrasActivos,
  nuevoRequestId,
  precioVigente,
  promoVigente,
  subtotalLinea,
} from "@/lib/pedidos/nuevo-pedido";
import {
  agregarProducto,
  armarComanda,
  cambiarCantidad,
  NOTA_MAX,
  totalComanda,
  unidadesDe,
  unidadesTotales,
  type LineaComanda,
} from "@/lib/salon/comanda";
import { precioAR } from "@/lib/pedidos/formato";
import {
  almacenDelNavegador,
  claveCacheMenu,
  esErrorDeRed,
  guardarCache,
  horaDeCache,
  leerCache,
  nuevaEnCola,
  type ComandaEnCola,
} from "@/lib/salon/offline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface CargarComandaProps {
  mesa: MesaSalon;
  telefonoLocal: string | null;
  /** La comanda ya está en cocina. */
  onEnviada: () => void | Promise<void>;
  /**
   * Sin red (ADR-024): la comanda no salió y queda guardada en el celular para mandarse sola.
   * Sin esta prop, un corte se muestra como error.
   */
  onEncolada?: (comanda: ComandaEnCola) => void;
  /** La mesa está libre en el servidor pero ya la abre una comanda guardada: no se vuelve a preguntar cuántos son. */
  comensalesEnCola?: number | null;
}

const paso =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40 [&_svg]:size-5";

/**
 * Armado de una comanda: el mozo toca productos del menú, revisa (cantidades, extras y nota
 * para cocina) y la manda. Si la mesa estaba libre, primero indica cuántos son y el envío la abre.
 */
export function CargarComanda({
  mesa,
  telefonoLocal,
  onEnviada,
  onEncolada,
  comensalesEnCola = null,
}: CargarComandaProps) {
  const libreEnServidor = mesa.estado === "LIBRE";
  // Abierta por una comanda guardada: para la pantalla ya no está libre.
  const libre = libreEnServidor && comensalesEnCola == null;

  const [menu, setMenu] = useState<MenuLocal | null>(null);
  const [errorMenu, setErrorMenu] = useState<string | null>(null);
  /** Epoch ms del menú guardado que se está mostrando sin conexión (ADR-024). */
  const [menuDesde, setMenuDesde] = useState<number | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);

  const [comensales, setComensales] = useState(() =>
    Math.min(2, Math.max(1, mesa.capacidad || 2)),
  );
  const [lineas, setLineas] = useState<LineaComanda[]>([]);
  const [revisar, setRevisar] = useState(false);
  /** Línea con los extras desplegados (una a la vez: algunos productos tienen más de diez). */
  const [extrasAbiertos, setExtrasAbiertos] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!telefonoLocal) return;
    const ctrl = new AbortController();
    menuApi
      .get(telefonoLocal, { signal: ctrl.signal })
      .then((m) => {
        setMenu(m);
        setErrorMenu(null);
        setMenuDesde(null);
        guardarCache(almacenDelNavegador(), claveCacheMenu(telefonoLocal), m);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        // Sin red: el menú de la última vez que hubo conexión.
        const cache = esErrorDeRed(e) ? leerCache<MenuLocal>(almacenDelNavegador(), claveCacheMenu(telefonoLocal)) : null;
        if (cache) {
          setMenu(cache.datos);
          setMenuDesde(cache.guardadoEn);
        } else {
          setErrorMenu(getErrorMessage(e));
        }
      });
    return () => ctrl.abort();
  }, [telefonoLocal]);

  const disponibles = useMemo(
    () =>
      (menu?.categorias ?? [])
        .map((c) => ({
          ...c,
          productos: c.productos.filter(
            (p) =>
              !p.esExtra && p.disponible !== false && p.estaAgotado !== true,
          ),
        }))
        .filter((c) => c.productos.length > 0),
    [menu],
  );

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    // Buscando se mira todo el menú: el filtro por categoría no tiene que esconder el resultado.
    if (q) {
      return disponibles
        .map((c) => ({
          ...c,
          productos: c.productos.filter((p) =>
            p.nombre.toLowerCase().includes(q),
          ),
        }))
        .filter((c) => c.productos.length > 0);
    }
    return categoria
      ? disponibles.filter((c) => c.nombre === categoria)
      : disponibles;
  }, [disponibles, busqueda, categoria]);

  const unidades = unidadesTotales(lineas);
  const total = totalComanda(lineas);

  const agregar = (producto: ProductoMenu) => {
    setLineas((ls) => agregarProducto(ls, producto, nuevoRequestId()));
    setError(null);
  };

  const editar = (clave: string, cambio: Partial<LineaComanda>) =>
    setLineas((ls) =>
      ls.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)),
    );

  const enviar = async () => {
    if (lineas.length === 0) return;
    setEnviando(true);
    setError(null);
    // El requestId va siempre: si se pierde la respuesta y se reintenta, no se duplica (ADR-024).
    const requestId = nuevoRequestId();
    const cuerpo = {
      ...armarComanda(
        lineas,
        libre ? comensales : libreEnServidor ? (comensalesEnCola ?? undefined) : undefined,
      ),
      requestId,
    };
    const guardar = () => {
      onEncolada?.(
        nuevaEnCola({
          id: requestId,
          mesaId: mesa.id,
          mesaNumero: mesa.numero,
          cuerpo,
          resumen: lineas.map((l) => ({
            cantidad: l.cantidad,
            producto: l.producto.nombre,
          })),
          total: totalComanda(lineas),
        }),
      );
      aviso.info(
        `Sin conexión: la comanda de la mesa ${mesa.numero} quedó guardada y sale sola cuando vuelva la señal`,
        { duration: 8_000 },
      );
      setRevisar(false);
      setLineas([]);
    };
    try {
      // El navegador ya sabe que no hay red: ni se intenta.
      if (onEncolada && typeof navigator !== "undefined" && navigator.onLine === false) {
        guardar();
        return;
      }
      const detalle = await salonApi.enviarComanda(mesa.id, cuerpo);
      aviso.ok(`Comanda de la mesa ${detalle.numero} enviada a cocina`);
      setRevisar(false);
      setLineas([]);
      await onEnviada();
    } catch (e) {
      // Solo la falta de red va a la cola: un 4xx/5xx es un error de verdad y se muestra.
      if (onEncolada && esErrorDeRed(e)) guardar();
      else setError(getErrorMessage(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col">
        <div className="flex-none border-b border-border">
          <div className="mx-auto flex max-w-2xl flex-col gap-2 px-4 pt-3 pb-2">
            {libre ? (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2">
                <p
                  id="mozo-comensales"
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <Users
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  ¿Cuántos son?
                </p>
                <div
                  role="group"
                  aria-labelledby="mozo-comensales"
                  className="flex items-center gap-2"
                >
                  <button
                    type="button"
                    aria-label="Un comensal menos"
                    disabled={comensales <= 1}
                    onClick={() => setComensales((n) => Math.max(1, n - 1))}
                    className={paso}
                  >
                    <Minus aria-hidden="true" />
                  </button>
                  <output
                    aria-live="polite"
                    className="w-8 text-center font-condensed text-2xl font-bold tabular-nums"
                    data-testid="comensales"
                  >
                    {comensales}
                  </output>
                  <button
                    type="button"
                    aria-label="Un comensal más"
                    disabled={comensales >= 30}
                    onClick={() => setComensales((n) => Math.min(30, n + 1))}
                    className={paso}
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}

            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label="Buscar producto"
                placeholder="Buscar producto"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="h-11 pl-9 text-base"
              />
            </div>

            {disponibles.length > 1 ? (
              <div
                role="group"
                aria-label="Filtrar por categoría"
                className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {[null, ...disponibles.map((c) => c.nombre)].map((nombre) => {
                  const activa = !busqueda.trim() && categoria === nombre;
                  return (
                    <button
                      key={nombre ?? "todas"}
                      type="button"
                      aria-pressed={activa}
                      onClick={() => {
                        setCategoria(nombre);
                        setBusqueda("");
                      }}
                      className={cn(
                        "h-9 shrink-0 rounded-full border px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        activa
                          ? "border-secondary bg-secondary text-secondary-foreground dark:border-foreground/40"
                          : "border-border text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {nombre ?? "Todo"}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-2xl px-4 py-3">
            {menuDesde != null ? (
              <p className="mb-3 text-xs text-muted-foreground" data-testid="menu-guardado">
                Sin conexión: menú guardado de las {horaDeCache(menuDesde)}.
                Los precios finales los confirma el local al recibir la
                comanda.
              </p>
            ) : null}
            {errorMenu ? (
              <p role="alert" className="text-sm text-destructive">
                No pudimos traer el menú: {errorMenu}
              </p>
            ) : !menu ? (
              <p className="text-sm text-muted-foreground" role="status">
                Cargando el menú…
              </p>
            ) : visibles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {busqueda.trim()
                  ? "Ningún producto coincide con la búsqueda."
                  : "No hay productos disponibles."}
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {visibles.map((c) => (
                  <section
                    key={`${c.id ?? "otros"}-${c.nombre}`}
                    aria-label={c.nombre}
                  >
                    <h2 className="mb-1.5 font-mono text-xs tracking-widest text-muted-foreground uppercase">
                      {c.nombre}
                    </h2>
                    <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
                      {c.productos.map((p) => {
                        const promo = promoVigente(p);
                        const cargadas = unidadesDe(lineas, p.id);
                        return (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => agregar(p)}
                              className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-accent"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">
                                  <span className="sr-only">Agregar </span>
                                  {p.nombre}
                                </span>
                                <span className="block text-xs text-muted-foreground tabular-nums">
                                  {promo ? (
                                    <>
                                      <span className="text-foreground">
                                        {precioAR.format(precioVigente(p))}
                                      </span>{" "}
                                      <s>{precioAR.format(Number(p.precio))}</s>{" "}
                                      <span className="font-medium text-brand-ink">
                                        promo
                                      </span>
                                    </>
                                  ) : (
                                    precioAR.format(Number(p.precio))
                                  )}
                                </span>
                              </span>
                              {cargadas > 0 ? (
                                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 font-mono text-sm font-bold text-primary-foreground tabular-nums">
                                  <span className="sr-only">ya hay </span>
                                  {cargadas}
                                </span>
                              ) : null}
                              <Plus
                                className="size-5 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex-none border-t border-border bg-card p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-2xl">
            {unidades === 0 ? (
              <p className="flex h-14 items-center justify-center text-sm text-muted-foreground">
                Tocá un producto para sumarlo a la comanda.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setRevisar(true)}
                className="flex h-14 w-full items-center justify-between gap-3 rounded-md bg-primary px-4 font-semibold text-primary-foreground transition-colors outline-none hover:bg-primary/85 focus-visible:ring-4 focus-visible:ring-ring/50"
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-primary-foreground px-2 font-mono text-sm text-primary tabular-nums">
                    {unidades}
                  </span>
                  Revisar comanda
                </span>
                <span
                  className="font-mono tabular-nums"
                  data-testid="comanda-total"
                >
                  {precioAR.format(total)}
                </span>
              </button>
            )}
          </div>
        </div>
      </main>

      <Sheet open={revisar} onOpenChange={(o) => !enviando && setRevisar(o)}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="max-h-[92dvh] gap-0 rounded-t-xl p-0"
        >
          <SheetHeader className="flex-none border-b border-border px-4 py-3">
            <SheetTitle className="font-condensed text-2xl tracking-wide">
              Comanda de la mesa {mesa.numero}
            </SheetTitle>
            <SheetDescription>
              {libre ? `Abre la mesa para ${comensales}. ` : ""}Revisá
              cantidades, extras y notas antes de mandarla a cocina.
            </SheetDescription>
          </SheetHeader>

          <ul
            aria-label="Productos de la comanda"
            className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-y-auto px-4 py-3"
          >
            {lineas.map((l) => {
              const extras = extrasActivos(l.producto);
              return (
                <li
                  key={l.clave}
                  className="rounded-md border border-border bg-card p-3"
                >
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-sm font-medium">
                      {l.producto.nombre}
                    </p>
                    <button
                      type="button"
                      aria-label={
                        l.cantidad === 1
                          ? `Quitar ${l.producto.nombre}`
                          : `Quitar una unidad de ${l.producto.nombre}`
                      }
                      onClick={() =>
                        setLineas((ls) => cambiarCantidad(ls, l.clave, -1))
                      }
                      className={paso}
                    >
                      {l.cantidad === 1 ? (
                        <Trash2 aria-hidden="true" />
                      ) : (
                        <Minus aria-hidden="true" />
                      )}
                    </button>
                    <span
                      className="w-6 text-center font-mono text-base font-semibold tabular-nums"
                      aria-label={`Cantidad de ${l.producto.nombre}`}
                    >
                      {l.cantidad}
                    </span>
                    <button
                      type="button"
                      aria-label={`Sumar una unidad de ${l.producto.nombre}`}
                      onClick={() =>
                        setLineas((ls) => cambiarCantidad(ls, l.clave, 1))
                      }
                      className={paso}
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center gap-3">
                    <Input
                      aria-label={`Nota para cocina de ${l.producto.nombre}`}
                      placeholder="Nota para cocina (sin cebolla, bien cocida…)"
                      value={l.nota}
                      maxLength={NOTA_MAX}
                      autoComplete="off"
                      onChange={(e) =>
                        editar(l.clave, { nota: e.target.value })
                      }
                      className="h-10 flex-1 text-base sm:text-sm"
                    />
                    <span className="shrink-0 font-mono text-sm tabular-nums">
                      {precioAR.format(subtotalLinea(l))}
                    </span>
                  </div>

                  {extras.length > 0 ? (
                    <>
                      <button
                        type="button"
                        aria-expanded={extrasAbiertos === l.clave}
                        aria-controls={`mozo-extras-${l.clave}`}
                        onClick={() =>
                          setExtrasAbiertos((a) =>
                            a === l.clave ? null : l.clave,
                          )
                        }
                        className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-md text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            "size-4 shrink-0 transition-transform",
                            extrasAbiertos === l.clave && "rotate-180",
                          )}
                        />
                        <span className="shrink-0 font-medium">
                          Extras
                          {l.extrasIds.length > 0
                            ? ` (${l.extrasIds.length})`
                            : ""}
                        </span>
                        <span className="truncate text-muted-foreground">
                          {l.extrasIds.length > 0
                            ? extras
                                .filter((e) => l.extrasIds.includes(e.id))
                                .map((e) => e.nombre)
                                .join(", ")
                            : "tocá para agregar"}
                        </span>
                      </button>
                      {extrasAbiertos === l.clave ? (
                        <div
                          id={`mozo-extras-${l.clave}`}
                          role="group"
                          aria-label={`Extras de ${l.producto.nombre}`}
                          className="flex flex-wrap gap-2 pb-1"
                        >
                          {extras.map((ex) => {
                            const marcado = l.extrasIds.includes(ex.id);
                            return (
                              <button
                                key={ex.id}
                                type="button"
                                aria-pressed={marcado}
                                disabled={!!ex.esObligatorio}
                                onClick={() =>
                                  editar(l.clave, {
                                    extrasIds: marcado
                                      ? l.extrasIds.filter((id) => id !== ex.id)
                                      : [...l.extrasIds, ex.id],
                                  })
                                }
                                className={cn(
                                  "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-70",
                                  marcado
                                    ? "border-primary bg-primary/15 text-foreground"
                                    : "border-border text-muted-foreground hover:bg-muted",
                                )}
                              >
                                {ex.nombre}{" "}
                                <span className="tabular-nums">
                                  +
                                  {precioAR.format(
                                    Number(ex.precioAdicional ?? 0),
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </li>
              );
            })}
            {lineas.length === 0 ? (
              <li className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                La comanda quedó vacía. Cerrá y sumá productos.
              </li>
            ) : null}
          </ul>

          <div className="flex-none border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto flex max-w-2xl flex-col gap-2">
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Total estimado {precioAR.format(total)}. El final lo calcula
                  el servidor.
                </p>
              )}
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 px-4"
                  disabled={enviando}
                  onClick={() => setRevisar(false)}
                >
                  Seguir cargando
                </Button>
                <Button
                  type="button"
                  className="h-12"
                  disabled={enviando || lineas.length === 0}
                  onClick={() => void enviar()}
                >
                  <Send aria-hidden="true" />
                  {enviando ? "Enviando…" : "Enviar a cocina"}
                </Button>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
