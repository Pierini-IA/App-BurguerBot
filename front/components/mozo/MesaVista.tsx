"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { aviso } from "@/lib/salon/aviso";
import { ArrowLeftRight, Ban, BellRing, Check, Plus, Receipt, Users, Wallet } from "lucide-react";
import { salonApi, type ComandaSalon, type MesaDetalle, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { ETIQUETA_ESTADO_MESA, tiempoAbierta } from "@/lib/salon/comanda";
import { horaCorta, precioAR } from "@/lib/pedidos/formato";
import { EstadoPedido } from "@/types/api";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { NotaItem } from "@/components/pedidos/nota-item";
import { cn } from "@/lib/utils";
import { CobrarDialog } from "./CobrarDialog";
import { MoverMesaDialog } from "./MoverMesaDialog";

interface MesaVistaProps {
  mesa: MesaSalon;
  /** Todas las mesas: para elegir a cuál mover la cuenta o con cuál unirla. */
  mesas: MesaSalon[];
  /** Cambia con cada aviso del salón: vuelve a pedir el detalle. */
  version: number;
  ahoraMs: number;
  onCambio: () => void;
  onCobrada: () => void;
  onMovida: (destinoMesaId: number) => void;
  /** Sin conexión no se cobra, no se pide la cuenta, no se mueve ni se entrega. */
  enLinea?: boolean;
}

const accion =
  "flex h-14 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-semibold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

/**
 * La cuenta de una mesa abierta: sus comandas con el estado de cocina, el total y las acciones
 * del mozo (agregar, marcar entregada, anular una que la cocina no empezó, pedir la cuenta,
 * cobrar y cambiar o unir la mesa).
 */
export function MesaVista({ mesa, mesas, version, ahoraMs, onCambio, onCobrada, onMovida, enLinea = true }: MesaVistaProps) {
  const sinRed = !enLinea;
  const router = useRouter();
  const [detalle, setDetalle] = useState<MesaDetalle | null>(null);
  const [aAnular, setAAnular] = useState<ComandaSalon | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<string | null>(null);
  const [cobrar, setCobrar] = useState(false);
  const [mover, setMover] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    salonApi
      .mesa(mesa.id, { signal: ctrl.signal })
      .then((d) => {
        setDetalle(d);
        setError(null);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(getErrorMessage(e));
      });
    return () => ctrl.abort();
  }, [mesa.id, version]);

  const actual = detalle ?? mesa;
  const comandas = detalle?.comandasDetalle ?? [];
  const total = Number(actual.total ?? 0);
  const abierta = tiempoAbierta(actual.abiertaEn, ahoraMs);
  const cuentaPedida = actual.estado === "CUENTA_PEDIDA";
  const hayComandas = (actual.comandas ?? 0) > 0;

  const ejecutar = async (clave: string, tarea: () => Promise<MesaDetalle>, ok: string) => {
    setProcesando(clave);
    try {
      const resultado = await tarea();
      setDetalle(resultado);
      aviso.ok(ok);
      onCambio();
      // Anular la última comanda libera la mesa: no queda cuenta que mostrar.
      if (resultado.estado === "LIBRE") router.replace("/mozo");
    } catch (e) {
      aviso.error(getErrorMessage(e));
    } finally {
      setProcesando(null);
    }
  };

  const anular = (comanda: ComandaSalon) => {
    setAAnular(null);
    void ejecutar(`anular-${comanda.id}`, () => salonApi.cancelarComanda(mesa.id, comanda.id), `Comanda #${comanda.id} anulada`);
  };

  return (
    <>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-4 p-4">
          <section aria-label="Resumen de la mesa" className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1 text-sm">
              <span
                className={cn(
                  "inline-flex w-fit items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-semibold",
                  cuentaPedida ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"
                )}
                data-testid="estado-mesa"
              >
                {cuentaPedida ? <Receipt className="size-3.5" aria-hidden="true" /> : null}
                {ETIQUETA_ESTADO_MESA[actual.estado]}
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Users className="size-4" aria-hidden="true" />
                {actual.comensales ?? "–"} {actual.comensales === 1 ? "persona" : "personas"}
                {abierta ? ` · hace ${abierta}` : ""}
                {actual.mozo ? ` · ${actual.mozo}` : ""}
              </span>
            </div>
            <p className="text-right">
              <span className="block text-xs text-muted-foreground">Total de la mesa</span>
              <span className="font-condensed text-3xl leading-none font-bold tabular-nums" data-testid="total-mesa">
                {precioAR.format(total)}
              </span>
            </p>
          </section>

          {error && !detalle ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              No pudimos traer la cuenta: {error}
            </p>
          ) : !detalle ? (
            <div aria-busy="true" className="flex flex-col gap-3">
              <p className="sr-only" role="status">
                Cargando la cuenta…
              </p>
              <div className="h-28 rounded-md bg-muted motion-safe:animate-pulse" aria-hidden="true" />
              <div className="h-28 rounded-md bg-muted motion-safe:animate-pulse" aria-hidden="true" />
            </div>
          ) : comandas.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
              La mesa está abierta pero todavía no tiene comandas.
            </p>
          ) : (
            <ul aria-label="Comandas de la mesa" className="flex flex-col gap-3">
              {comandas.map((c) => (
                <Comanda
                  key={c.id}
                  comanda={c}
                  procesando={sinRed || procesando === `entregar-${c.id}` || procesando === `anular-${c.id}`}
                  sinRed={sinRed}
                  onAnular={() => setAAnular(c)}
                  onEntregar={() =>
                    void ejecutar(
                      `entregar-${c.id}`,
                      () => salonApi.entregarComanda(mesa.id, c.id),
                      `Comanda #${c.id} entregada en la mesa`
                    )
                  }
                />
              ))}
            </ul>
          )}

          <button
            type="button"
            disabled={sinRed}
            onClick={() => setMover(true)}
            className="inline-flex h-11 w-fit items-center gap-2 self-center rounded-md px-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
          >
            <ArrowLeftRight className="size-4" aria-hidden="true" />
            Cambiar o unir mesa
          </button>
        </div>
      </main>

      {sinRed ? (
        <p
          data-testid="cuenta-sin-conexion"
          className="flex-none border-t border-border bg-card px-4 pt-2 text-center text-xs font-medium text-muted-foreground"
        >
          Necesitás conexión para cobrar, pedir la cuenta, entregar o mover la mesa.
        </p>
      ) : null}
      <nav
        aria-label="Acciones de la mesa"
        className="grid flex-none grid-cols-3 gap-2 border-t border-border bg-card p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <Link
          href={`/mozo?mesa=${mesa.id}&cargar=1`}
          className={cn(
            accion,
            cuentaPedida ? "border border-border hover:bg-muted" : "bg-primary text-primary-foreground hover:bg-primary/85"
          )}
        >
          <Plus aria-hidden="true" />
          Agregar
        </Link>
        <button
          type="button"
          disabled={sinRed || !hayComandas || cuentaPedida || procesando !== null}
          onClick={() => void ejecutar("cuenta", () => salonApi.pedirCuenta(mesa.id), `Mesa ${mesa.numero}: cuenta pedida`)}
          className={cn(accion, "border border-border hover:bg-muted")}
        >
          <Receipt aria-hidden="true" />
          {cuentaPedida ? "Cuenta pedida" : "Pedir cuenta"}
        </button>
        <button
          type="button"
          disabled={sinRed || !hayComandas || procesando !== null}
          onClick={() => setCobrar(true)}
          className={cn(
            accion,
            cuentaPedida ? "bg-primary text-primary-foreground hover:bg-primary/85" : "border border-border hover:bg-muted"
          )}
        >
          <Wallet aria-hidden="true" />
          Cobrar
        </button>
      </nav>

      <CobrarDialog
        open={cobrar}
        onOpenChange={setCobrar}
        mesa={actual}
        onCobrada={(cobro) => {
          aviso.ok(
            `Mesa ${cobro.numero} cobrada · ${precioAR.format(Number(cobro.total) + Number(cobro.propina ?? 0))}`
          );
          onCobrada();
        }}
      />
      <MoverMesaDialog
        open={mover}
        onOpenChange={setMover}
        mesa={actual}
        libres={mesas.filter((m) => m.estado === "LIBRE")}
        ocupadas={mesas.filter((m) => m.estado !== "LIBRE" && m.id !== mesa.id)}
        onMovida={(destino) => {
          aviso.ok(`La cuenta pasó a la mesa ${destino.numero}`);
          onMovida(destino.id);
        }}
        onUnida={(unida, origen) => {
          setDetalle(unida);
          aviso.ok(`La mesa ${origen.numero} se unió a la mesa ${unida.numero}`);
          onCambio();
        }}
      />
      <AlertDialog open={aAnular !== null} onOpenChange={(o) => !o && setAAnular(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Anular la comanda #{aAnular?.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              La cocina todavía no la empezó. Se saca de la cuenta y el stock vuelve. No se puede deshacer: si hace
              falta, se carga de nuevo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Volver</AlertDialogCancel>
            <Button type="button" variant="destructive" className="h-11" onClick={() => aAnular && anular(aAnular)}>
              <Ban aria-hidden="true" />
              Anular comanda
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Comanda({
  comanda,
  procesando,
  onEntregar,
  onAnular,
  sinRed,
}: {
  comanda: ComandaSalon;
  procesando: boolean;
  onEntregar: () => void;
  onAnular: () => void;
  sinRed?: boolean;
}) {
  const lista = comanda.estado === EstadoPedido.LISTO;
  // Solo mientras la cocina no la empezó (ADR-023). CONFIRMADO es un PENDIENTE de datos viejos.
  const anulable = comanda.estado === EstadoPedido.PENDIENTE || comanda.estado === EstadoPedido.CONFIRMADO;
  const entregada = comanda.estado === EstadoPedido.ENTREGADO;
  return (
    <li
      data-testid={`comanda-${comanda.id}`}
      className={cn("rounded-md border bg-card", lista ? "border-2 border-primary" : "border-border")}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-sm font-semibold">
          Comanda #{comanda.id}
          <span className="font-normal text-muted-foreground"> · {horaCorta(comanda.horaPedido)}</span>
        </p>
        <span
          data-estado={comanda.estado}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold",
            lista ? "bg-primary text-primary-foreground" : "border border-border bg-background text-foreground"
          )}
        >
          {lista ? <BellRing className="size-3.5" aria-hidden="true" /> : null}
          {entregada ? <Check className="size-3.5" aria-hidden="true" /> : null}
          {comanda.estadoNombre}
        </span>
      </div>
      <ul className="flex flex-col gap-2 px-3 py-2">
        {comanda.items.map((item, i) => (
          <li key={i} className="flex flex-col gap-1 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0">
                <span className="font-mono font-semibold tabular-nums">{item.cantidad}×</span> {item.producto}
              </p>
              <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {precioAR.format(Number(item.subtotal ?? 0))}
              </span>
            </div>
            {item.extras?.length ? <p className="text-xs text-muted-foreground">+ {item.extras.join(", ")}</p> : null}
            {item.observaciones ? <NotaItem texto={item.observaciones} /> : null}
          </li>
        ))}
      </ul>
      {lista ? (
        <div className="border-t border-border p-2">
          <Button type="button" className="h-11 w-full" disabled={procesando} onClick={onEntregar}>
            <Check aria-hidden="true" />
            {procesando && !sinRed ? "Marcando…" : "Ya la llevé a la mesa"}
          </Button>
        </div>
      ) : anulable ? (
        <div className="flex justify-end border-t border-border px-2 py-1">
          <button
            type="button"
            disabled={procesando}
            onClick={onAnular}
            aria-label={`Anular la comanda #${comanda.id}`}
            className="inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40"
          >
            <Ban className="size-4" aria-hidden="true" />
            {procesando && !sinRed ? "Anulando…" : "Anular"}
          </button>
        </div>
      ) : null}
    </li>
  );
}
