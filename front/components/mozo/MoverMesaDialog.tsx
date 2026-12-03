"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { salonApi, type MesaDetalle, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";

interface MoverMesaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mesa: MesaSalon;
  libres: MesaSalon[];
  onMovida: (destino: MesaDetalle) => void;
}

/** Pasa la cuenta abierta (comensales y comandas) a otra mesa que esté libre. */
export function MoverMesaDialog({ open, onOpenChange, mesa, libres, onMovida }: MoverMesaDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [moviendo, setMoviendo] = useState<number | null>(null);

  const mover = async (destino: MesaSalon) => {
    setMoviendo(destino.id);
    setError(null);
    try {
      const resultado = await salonApi.mover(mesa.id, destino.id);
      onOpenChange(false);
      onMovida(resultado);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setMoviendo(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => moviendo === null && onOpenChange(o)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-condensed text-2xl tracking-wide">Cambiar la mesa {mesa.numero}</DialogTitle>
          <DialogDescription>Elegí la mesa libre a la que pasan los comensales y su cuenta.</DialogDescription>
        </DialogHeader>

        {libres.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            No hay mesas libres en este momento.
          </p>
        ) : (
          <ul aria-label="Mesas libres" className="grid grid-cols-3 gap-2">
            {libres.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={moviendo !== null}
                  onClick={() => void mover(m)}
                  className="flex h-16 w-full flex-col items-center justify-center rounded-md border-2 border-border bg-card transition-colors outline-none hover:border-foreground/40 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                >
                  <span className="font-condensed text-2xl leading-none font-bold tabular-nums">
                    <span className="sr-only">Pasar a la mesa </span>
                    {m.numero}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {moviendo === m.id ? "Pasando…" : `para ${m.capacidad}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
