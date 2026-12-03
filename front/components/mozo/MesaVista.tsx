"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { aviso } from "@/lib/salon/aviso";
import { ArrowLeftRight, BellRing, Check, Plus, Receipt, Users, Wallet } from "lucide-react";
import { salonApi, type ComandaSalon, type MesaDetalle, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { ETIQUETA_ESTADO_MESA, tiempoAbierta } from "@/lib/salon/comanda";
import { horaCorta, precioAR } from "@/lib/pedidos/formato";
import { EstadoPedido } from "@/types/api";
import { Button } from "@/components/ui/button";
import { NotaItem } from "@/components/pedidos/nota-item";
import { cn } from "@/lib/utils";
import { CobrarDialog } from "./CobrarDialog";
import { MoverMesaDialog } from "./MoverMesaDialog";

interface MesaVistaProps {
  mesa: MesaSalon;
  /** Todas las mesas: para elegir a cuál mover la cuenta. */
  mesas: MesaSalon[];
  /** Cambia con cada aviso del salón: vuelve a pedir el detalle. */
  version: number;
  ahoraMs: number;
  onCambio: () => void;
  onCobrada: () => void;
  onMovida: (destinoMesaId: number) => void;
}

const accion =
  "flex h-14 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-semibold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

/**
 * La cuenta de una mesa abierta: sus comandas con el estado de cocina, el total y las acciones
 * del mozo (agregar, marcar entregada, pedir la cuenta, cobrar y cambiar de mesa).
 */
export function MesaVista({ mesa, mesas, version, ahoraMs, onCambio, onCobrada, onMovida }: MesaVistaProps) {
  const [detalle, setDetalle] = useState<MesaDetalle | null>(null);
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
      setDetalle(await tarea());
      aviso.ok(ok);
      onCambio();
    } catch (e) {
      aviso.error(getErrorMessage(e));
    } finally {
      setProcesando(null);
    }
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
                  procesando={procesando === `entregar-${c.id}`}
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
            onClick={() => setMover(true)}
            className="inline-flex h-11 w-fit items-center gap-2 self-center rounded-md px-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ArrowLeftRight className="size-4" aria-hidden="true" />
            Cambiar de mesa
          </button>
        </div>
      </main>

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
          disabled={!hayComandas || cuentaPedida || procesando !== null}
          onClick={() => void ejecutar("cuenta", () => salonApi.pedirCuenta(mesa.id), `Mesa ${mesa.numero}: cuenta pedida`)}
          className={cn(accion, "border border-border hover:bg-muted")}
        >
          <Receipt aria-hidden="true" />
          {cuentaPedida ? "Cuenta pedida" : "Pedir cuenta"}
        </button>
        <button
          type="button"
          disabled={!hayComandas || procesando !== null}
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
        onMovida={(destino) => {
          aviso.ok(`La cuenta pasó a la mesa ${destino.numero}`);
          onMovida(destino.id);
        }}
      />
    </>
  );
}

function Comanda({ comanda, procesando, onEntregar }: { comanda: ComandaSalon; procesando: boolean; onEntregar: () => void }) {
  const lista = comanda.estado === EstadoPedido.LISTO;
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
            {procesando ? "Marcando…" : "Ya la llevé a la mesa"}
          </Button>
        </div>
      ) : null}
    </li>
  );
}
