"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { salonApi, type CobroMesa, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { MEDIOS_PAGO } from "@/lib/pedidos/nuevo-pedido";
import { leerMonto, PROPINAS_SUGERIDAS, propinaDe } from "@/lib/salon/comanda";
import { precioAR } from "@/lib/pedidos/formato";
import { cn } from "@/lib/utils";

interface CobrarDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mesa: MesaSalon;
  onCobrada: (cobro: CobroMesa) => void;
}

const opcion =
  "flex min-h-11 items-center justify-center rounded-md border px-2 text-center text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const opcionActiva = "border-primary bg-primary/15 text-foreground";
const opcionInactiva = "border-border text-muted-foreground hover:bg-muted";

type Propina = (typeof PROPINAS_SUGERIDAS)[number] | "OTRO";

/** Cobro de la mesa: medio de pago y propina. Al confirmar se cierran las comandas y la mesa queda libre. */
export function CobrarDialog({ open, onOpenChange, mesa, onCobrada }: CobrarDialogProps) {
  const [medioPago, setMedioPago] = useState("EFECTIVO");
  const [propina, setPropina] = useState<Propina>(0);
  const [otro, setOtro] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const total = Number(mesa.total ?? 0);
  const montoPropina = propina === "OTRO" ? leerMonto(otro) : propinaDe(total, propina);
  const aCobrar = total + (montoPropina ?? 0);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (montoPropina == null) {
      setError("Revisá la propina: tiene que ser un monto en pesos.");
      document.getElementById("cobro-propina")?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const cobro = await salonApi.cobrar(mesa.id, { medioPago, ...(montoPropina > 0 ? { propina: montoPropina } : {}) });
      onOpenChange(false);
      onCobrada(cobro);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !enviando && onOpenChange(o)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={confirmar} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="font-condensed text-2xl tracking-wide">Cobrar mesa {mesa.numero}</DialogTitle>
            <DialogDescription>
              {mesa.comandas} {mesa.comandas === 1 ? "comanda" : "comandas"} · {precioAR.format(total)}. Al cobrar, la mesa queda libre.
            </DialogDescription>
          </DialogHeader>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Medio de pago</legend>
            <div role="radiogroup" aria-label="Medio de pago" className="grid grid-cols-2 gap-2">
              {MEDIOS_PAGO.map((m) => (
                <button
                  key={m.valor}
                  type="button"
                  role="radio"
                  aria-checked={medioPago === m.valor}
                  onClick={() => setMedioPago(m.valor)}
                  className={cn(opcion, medioPago === m.valor ? opcionActiva : opcionInactiva)}
                >
                  {m.etiqueta}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Propina</legend>
            <div role="radiogroup" aria-label="Propina" className="grid grid-cols-4 gap-2">
              {PROPINAS_SUGERIDAS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={propina === p}
                  onClick={() => {
                    setPropina(p);
                    setError(null);
                  }}
                  className={cn(opcion, "flex-col", propina === p ? opcionActiva : opcionInactiva)}
                >
                  {p === 0 ? "Sin propina" : `${p}%`}
                  {p > 0 ? <span className="text-xs font-normal tabular-nums">{precioAR.format(propinaDe(total, p))}</span> : null}
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={propina === "OTRO"}
                onClick={() => {
                  setPropina("OTRO");
                  setError(null);
                }}
                className={cn(opcion, propina === "OTRO" ? opcionActiva : opcionInactiva)}
              >
                Otro monto
              </button>
            </div>
            {propina === "OTRO" ? (
              <div className="mt-2">
                <label htmlFor="cobro-propina" className="mb-1 block text-xs text-muted-foreground">
                  Propina en pesos
                </label>
                <Input
                  id="cobro-propina"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Ej.: 1500"
                  value={otro}
                  aria-invalid={montoPropina == null}
                  onChange={(e) => {
                    setOtro(e.target.value);
                    setError(null);
                  }}
                  className="h-11 text-base"
                />
              </div>
            ) : null}
          </fieldset>

          <dl className="flex items-baseline justify-between border-t border-border pt-3">
            <dt className="text-sm text-muted-foreground">
              A cobrar{montoPropina ? ` (con ${precioAR.format(montoPropina)} de propina)` : ""}
            </dt>
            <dd className="font-condensed text-3xl leading-none font-bold tabular-nums" data-testid="cobro-total">
              {precioAR.format(aCobrar)}
            </dd>
          </dl>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" className="h-11" onClick={() => onOpenChange(false)} disabled={enviando}>
              Cancelar
            </Button>
            <Button type="submit" className="h-11" disabled={enviando}>
              {enviando ? "Cobrando…" : "Cobrar y liberar la mesa"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
