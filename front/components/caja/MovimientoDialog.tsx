"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cajaApi, type Caja, type TipoMovimiento } from "@/lib/api/caja";
import { getErrorMessage } from "@/lib/api/axios";
import { CONCEPTO_MAX, leerMontoObligatorio, pesos } from "@/lib/caja/caja";

interface MovimientoDialogProps {
  /** `null` = cerrado. */
  tipo: TipoMovimiento | null;
  onCerrar: () => void;
  onRegistrado: (caja: Caja) => void;
}

const TEXTOS: Record<TipoMovimiento, { titulo: string; ayuda: string; ejemplo: string; boton: string }> = {
  INGRESO: {
    titulo: "Registrar ingreso",
    ayuda: "Efectivo que entra a la caja y no es una venta: cambio, un aporte.",
    ejemplo: "Ej.: cambio del banco",
    boton: "Registrar ingreso",
  },
  EGRESO: {
    titulo: "Registrar egreso",
    ayuda: "Efectivo que sale de la caja: pago a un proveedor, un retiro.",
    ejemplo: "Ej.: pago al proveedor de pan",
    boton: "Registrar egreso",
  },
};

/** Ingreso o egreso de efectivo con monto y concepto. */
export function MovimientoDialog({ tipo, onCerrar, onRegistrado }: MovimientoDialogProps) {
  const [monto, setMonto] = useState("");
  const [concepto, setConcepto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  /** Cierra y deja el formulario limpio para la próxima vez. */
  const cerrar = () => {
    setMonto("");
    setConcepto("");
    setError(null);
    onCerrar();
  };

  const textos = TEXTOS[tipo ?? "INGRESO"];
  const valor = leerMontoObligatorio(monto);

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tipo) return;
    if (valor == null || valor <= 0) {
      setError("Escribí un monto mayor a 0, por ejemplo 1.500 o 1.500,50.");
      document.getElementById("movimiento-monto")?.focus();
      return;
    }
    if (!concepto.trim()) {
      setError("Escribí el concepto: para qué entró o salió la plata.");
      document.getElementById("movimiento-concepto")?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const caja = await cajaApi.registrarMovimiento({ tipo, monto: valor, concepto: concepto.trim() });
      setMonto("");
      setConcepto("");
      onRegistrado(caja);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={tipo != null} onOpenChange={(o) => !o && !enviando && cerrar()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={confirmar} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle className="font-condensed text-2xl tracking-wide">{textos.titulo}</DialogTitle>
            <DialogDescription>{textos.ayuda}</DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor="movimiento-monto" className="mb-1 block text-sm font-medium">
              Monto en pesos
            </label>
            <Input
              id="movimiento-monto"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Ej.: 1.500"
              value={monto}
              aria-invalid={!!monto.trim() && (valor == null || valor <= 0)}
              aria-describedby="movimiento-monto-ayuda"
              onChange={(e) => {
                setMonto(e.target.value);
                setError(null);
              }}
              className="h-11 text-base"
            />
            <p id="movimiento-monto-ayuda" className="mt-1 text-xs text-muted-foreground">
              {valor != null && valor > 0 ? `Se ${tipo === "EGRESO" ? "restan" : "suman"} ${pesos(valor)} al efectivo esperado.` : "Podés usar punto de miles y coma para los centavos."}
            </p>
          </div>

          <div>
            <label htmlFor="movimiento-concepto" className="mb-1 block text-sm font-medium">
              Concepto
            </label>
            <Input
              id="movimiento-concepto"
              autoComplete="off"
              maxLength={CONCEPTO_MAX}
              placeholder={textos.ejemplo}
              value={concepto}
              onChange={(e) => {
                setConcepto(e.target.value);
                setError(null);
              }}
              className="h-11 text-base"
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" className="h-11" onClick={cerrar} disabled={enviando}>
              Cancelar
            </Button>
            <Button type="submit" className="h-11" disabled={enviando}>
              {enviando ? "Guardando…" : textos.boton}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
