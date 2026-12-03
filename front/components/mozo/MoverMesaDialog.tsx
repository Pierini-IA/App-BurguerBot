"use client";

import { useState } from "react";
import { ArrowLeft, Combine } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { salonApi, type MesaDetalle, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { precioAR } from "@/lib/pedidos/formato";

interface MoverMesaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mesa: MesaSalon;
  libres: MesaSalon[];
  /** Otras mesas abiertas (ocupadas o con la cuenta pedida): para unir con esta (ADR-023). */
  ocupadas?: MesaSalon[];
  onMovida: (destino: MesaDetalle) => void;
  /** Se unió otra mesa a esta. Si no viene, se usa `onMovida`. */
  onUnida?: (mesa: MesaDetalle, origen: MesaSalon) => void;
}

const botonMesa =
  "flex h-16 w-full flex-col items-center justify-center rounded-md border-2 border-border bg-card transition-colors outline-none hover:border-foreground/40 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

/**
 * Cambiar o unir la mesa:
 * - "Pasar a": la cuenta abierta (comensales y comandas) se va a una mesa libre;
 * - "Unir con" (ADR-023): la cuenta de otra mesa abierta se suma a esta, que conserva su hora de
 *   apertura, y la otra queda libre. Pide confirmación con el total que va a quedar.
 */
export function MoverMesaDialog({ open, onOpenChange, mesa, libres, ocupadas = [], onMovida, onUnida }: MoverMesaDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<number | null>(null);
  const [aUnir, setAUnir] = useState<MesaSalon | null>(null);

  const cerrar = (o: boolean) => {
    if (procesando !== null) return;
    if (!o) {
      setAUnir(null);
      setError(null);
    }
    onOpenChange(o);
  };

  const mover = async (destino: MesaSalon) => {
    setProcesando(destino.id);
    setError(null);
    try {
      const resultado = await salonApi.mover(mesa.id, destino.id);
      onOpenChange(false);
      onMovida(resultado);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(null);
    }
  };

  const unir = async (origen: MesaSalon) => {
    setProcesando(origen.id);
    setError(null);
    try {
      const resultado = await salonApi.unir(mesa.id, origen.id);
      setAUnir(null);
      onOpenChange(false);
      if (onUnida) onUnida(resultado, origen);
      else onMovida(resultado);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(null);
    }
  };

  const totalUnido = aUnir ? Number(mesa.total ?? 0) + Number(aUnir.total ?? 0) : 0;
  const comensalesUnidos = aUnir ? (mesa.comensales ?? 0) + (aUnir.comensales ?? 0) : 0;

  return (
    <Dialog open={open} onOpenChange={cerrar}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        {aUnir ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-condensed text-2xl tracking-wide">
                ¿Unir la mesa {aUnir.numero} a la {mesa.numero}?
              </DialogTitle>
              <DialogDescription>
                Las comandas de la mesa {aUnir.numero} pasan a la mesa {mesa.numero} y la {aUnir.numero} queda libre.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-md border border-border p-3 text-sm" data-testid="unir-resumen">
              <dt className="text-muted-foreground">Mesa {mesa.numero}</dt>
              <dd className="text-right font-mono tabular-nums">{precioAR.format(Number(mesa.total ?? 0))}</dd>
              <dt className="text-muted-foreground">Mesa {aUnir.numero}</dt>
              <dd className="text-right font-mono tabular-nums">{precioAR.format(Number(aUnir.total ?? 0))}</dd>
              <dt className="border-t border-border pt-1 font-semibold">Total de la mesa {mesa.numero}</dt>
              <dd className="border-t border-border pt-1 text-right font-condensed text-2xl font-bold tabular-nums" data-testid="unir-total">
                {precioAR.format(totalUnido)}
              </dd>
              {comensalesUnidos > 0 ? (
                <>
                  <dt className="text-muted-foreground">Comensales</dt>
                  <dd className="text-right tabular-nums">{comensalesUnidos}</dd>
                </>
              ) : null}
            </dl>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" className="h-11" disabled={procesando !== null} onClick={() => setAUnir(null)}>
                <ArrowLeft aria-hidden="true" />
                Volver
              </Button>
              <Button type="button" className="h-11" disabled={procesando !== null} onClick={() => void unir(aUnir)}>
                <Combine aria-hidden="true" />
                {procesando !== null ? "Uniendo…" : "Unir mesas"}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-condensed text-2xl tracking-wide">Cambiar o unir la mesa {mesa.numero}</DialogTitle>
              <DialogDescription>
                Pasá los comensales y su cuenta a una mesa libre, o sumá a esta mesa la cuenta de otra que ya está abierta.
              </DialogDescription>
            </DialogHeader>

            <section aria-labelledby="mover-pasar-a" className="flex flex-col gap-2">
              <h3 id="mover-pasar-a" className="text-sm font-semibold">
                Pasar a
              </h3>
              {libres.length === 0 ? (
                <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
                  No hay mesas libres en este momento.
                </p>
              ) : (
                <ul aria-label="Mesas libres" className="grid grid-cols-3 gap-2">
                  {libres.map((m) => (
                    <li key={m.id}>
                      <button type="button" disabled={procesando !== null} onClick={() => void mover(m)} className={botonMesa}>
                        <span className="font-condensed text-2xl leading-none font-bold tabular-nums">
                          <span className="sr-only">Pasar a la mesa </span>
                          {m.numero}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {procesando === m.id ? "Pasando…" : `para ${m.capacidad}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="mover-unir-con" className="flex flex-col gap-2">
              <h3 id="mover-unir-con" className="text-sm font-semibold">
                Unir con
              </h3>
              {ocupadas.length === 0 ? (
                <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
                  No hay otras mesas abiertas para unir.
                </p>
              ) : (
                <ul aria-label="Mesas abiertas" className="grid grid-cols-3 gap-2">
                  {ocupadas.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        disabled={procesando !== null}
                        onClick={() => {
                          setError(null);
                          setAUnir(m);
                        }}
                        className={botonMesa}
                      >
                        <span className="font-condensed text-2xl leading-none font-bold tabular-nums">
                          <span className="sr-only">Unir con la mesa </span>
                          {m.numero}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">{precioAR.format(Number(m.total ?? 0))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
