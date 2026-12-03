"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { HelpHint } from "@/components/ui/help-hint";
import { cajaApi, type Caja } from "@/lib/api/caja";
import { getErrorMessage } from "@/lib/api/axios";
import {
  AYUDA_DIFERENCIA,
  AYUDA_ESPERADO,
  OBSERVACIONES_MAX,
  diferenciaDe,
  leerMontoObligatorio,
  pesos,
} from "@/lib/caja/caja";
import { Diferencia } from "./ResumenCaja";

interface CerrarCajaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caja: Caja;
  onCerrada: (caja: Caja) => void;
}

/**
 * Arqueo: se escribe el efectivo contado y se ve en vivo el esperado y la diferencia. El
 * esperado final lo recalcula el servidor al cerrar (puede haber entrado una venta mientras
 * tanto), y es el que queda guardado.
 */
export function CerrarCajaDialog({ open, onOpenChange, caja, onCerrada }: CerrarCajaDialogProps) {
  const [contado, setContado] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  /** Al cerrar el diálogo (cancelar o confirmar) el formulario queda limpio. */
  const cambiarAbierto = (abierto: boolean) => {
    if (!abierto) {
      setContado("");
      setObservaciones("");
      setError(null);
    }
    onOpenChange(abierto);
  };

  const esperado = Number(caja.efectivoEsperado ?? 0);
  const valor = leerMontoObligatorio(contado);
  const diferencia = diferenciaDe(esperado, valor);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (valor == null) {
      setError("Escribí el efectivo que contaste, por ejemplo 25.000 o 25.000,50.");
      document.getElementById("cierre-contado")?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const obs = observaciones.trim();
      const cerrada = await cajaApi.cerrar({ efectivoContado: valor, ...(obs ? { observaciones: obs } : {}) });
      cambiarAbierto(false);
      onCerrada(cerrada);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !enviando && cambiarAbierto(o)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={confirmar} className="flex flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="font-condensed text-2xl tracking-wide">Cerrar caja</DialogTitle>
            <DialogDescription>
              Contá el efectivo que hay en la caja y escribilo. Después de cerrar no se puede editar.
            </DialogDescription>
          </DialogHeader>

          <dl className="grid grid-cols-2 gap-3 rounded-md border border-border p-3">
            <div>
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                Efectivo esperado
                <HelpHint label="Qué es el efectivo esperado">{AYUDA_ESPERADO}</HelpHint>
              </dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums" data-testid="cierre-esperado">
                {pesos(esperado)}
              </dd>
            </div>
            <div>
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                Diferencia
                <HelpHint label="Qué es la diferencia">{AYUDA_DIFERENCIA}</HelpHint>
              </dt>
              <dd className="mt-1 text-xl" data-testid="cierre-diferencia" aria-live="polite">
                {diferencia == null ? <span className="text-muted-foreground">—</span> : <Diferencia valor={diferencia} />}
              </dd>
            </div>
          </dl>

          <div>
            <label htmlFor="cierre-contado" className="mb-1 block text-sm font-medium">
              Efectivo contado
            </label>
            <Input
              id="cierre-contado"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Ej.: 25.000"
              value={contado}
              aria-invalid={!!contado.trim() && valor == null}
              aria-describedby="cierre-contado-ayuda"
              onChange={(e) => {
                setContado(e.target.value);
                setError(null);
              }}
              className="h-12 text-lg"
            />
            <p id="cierre-contado-ayuda" className="mt-1 text-xs text-muted-foreground">
              Solo billetes y monedas. Las transferencias, tarjetas y QR no se cuentan acá.
            </p>
          </div>

          <div>
            <label htmlFor="cierre-observaciones" className="mb-1 block text-sm font-medium">
              Observaciones <span className="font-normal text-muted-foreground">(opcional)</span>
            </label>
            <Textarea
              id="cierre-observaciones"
              maxLength={OBSERVACIONES_MAX}
              placeholder="Ej.: faltan 500, se le pagó al delivery en efectivo"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              className="rounded-md"
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" className="h-11" onClick={() => cambiarAbierto(false)} disabled={enviando}>
              Cancelar
            </Button>
            <Button type="submit" className="h-11" disabled={enviando}>
              {enviando ? "Cerrando…" : "Confirmar cierre"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
