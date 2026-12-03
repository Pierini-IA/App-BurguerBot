"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Lock, Minus, Plus, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cajaApi, type Caja, type TipoMovimiento } from "@/lib/api/caja";
import { getErrorMessage } from "@/lib/api/axios";
import { fechaHoraCorta, leerMontoObligatorio, pesos, textoDiferencia } from "@/lib/caja/caja";
import { cn } from "@/lib/utils";
import { ArqueoCaja, ListaMovimientos, TARJETA_CAJA, TilesCaja } from "./ResumenCaja";
import { MovimientoDialog } from "./MovimientoDialog";
import { CerrarCajaDialog } from "./CerrarCajaDialog";

/**
 * Turno de caja actual (ADR-022), el mismo en el panel (`/admin/caja`) y en la hoja del
 * mostrador: sin caja abierta muestra "Abrir caja"; abierta, el resumen en vivo, los movimientos
 * y "Cerrar caja"; recién cerrada, el arqueo.
 */
export function CajaPanel({ className }: { className?: string }) {
  // undefined = cargando; null = no hay caja abierta.
  const [caja, setCaja] = useState<Caja | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [actualizando, setActualizando] = useState(false);
  const [cerrada, setCerrada] = useState<Caja | null>(null);
  const [movimiento, setMovimiento] = useState<TipoMovimiento | null>(null);
  const [cerrando, setCerrando] = useState(false);

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setActualizando(true);
    try {
      const actual = await cajaApi.actual({ signal });
      setCaja(actual);
      setError(null);
    } catch (e) {
      if (signal?.aborted) return;
      setError(getErrorMessage(e) || "No se pudo cargar la caja");
    } finally {
      if (!signal?.aborted) setActualizando(false);
    }
  }, []);

  useEffect(() => {
    const control = new AbortController();
    void cargar(control.signal);
    return () => control.abort();
  }, [cargar]);

  if (caja === undefined) {
    if (error) return <ErrorCarga mensaje={error} onReintentar={() => void cargar()} className={className} />;
    return (
      <p role="status" className={cn("py-10 text-center text-sm text-muted-foreground", className)}>
        Cargando la caja…
      </p>
    );
  }

  if (!caja) {
    return (
      <div className={cn("flex flex-col gap-5", className)}>
        {cerrada ? (
          <section aria-labelledby="caja-cerrada-titulo" className="flex flex-col gap-3" data-testid="caja-cerrada">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="caja-cerrada-titulo" className="text-lg font-semibold">
                Caja cerrada
              </h2>
              <p className="text-xs text-muted-foreground">
                {fechaHoraCorta(cerrada.abiertaEn)} → {fechaHoraCorta(cerrada.cerradaEn)} · cerró {cerrada.cerradaPor}
              </p>
            </div>
            <ArqueoCaja caja={cerrada} />
            <TilesCaja caja={cerrada} />
          </section>
        ) : null}
        <AbrirCaja
          onAbierta={(nueva) => {
            setCerrada(null);
            setCaja(nueva);
            toast.success(`Caja abierta con ${pesos(nueva.montoInicial)}`);
          }}
          onYaAbierta={() => void cargar()}
        />
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-5", className)} data-testid="caja-abierta">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <span aria-hidden="true" className="size-2.5 rounded-full bg-primary" />
            Caja abierta
          </h2>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="caja-apertura">
            La abrió {caja.abiertaPor} el {fechaHoraCorta(caja.abiertaEn)} con {pesos(caja.montoInicial)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-md"
            onClick={() => void cargar()}
            disabled={actualizando}
            aria-label="Actualizar el resumen de la caja"
          >
            <RefreshCw className={cn(actualizando && "motion-safe:animate-spin")} aria-hidden="true" />
            Actualizar
          </Button>
          <Button type="button" className="h-11 rounded-md px-4" onClick={() => setCerrando(true)}>
            <Lock aria-hidden="true" />
            Cerrar caja
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <TilesCaja caja={caja} />

      <section aria-labelledby="caja-movimientos-titulo" className={TARJETA_CAJA}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 id="caja-movimientos-titulo" className="text-sm font-semibold">
            Ingresos y egresos de efectivo
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button type="button" variant="outline" className="h-11 rounded-md" onClick={() => setMovimiento("INGRESO")}>
              <Plus aria-hidden="true" />
              Registrar ingreso
            </Button>
            <Button type="button" variant="outline" className="h-11 rounded-md" onClick={() => setMovimiento("EGRESO")}>
              <Minus aria-hidden="true" />
              Registrar egreso
            </Button>
          </div>
        </div>
        <div className="mt-2">
          <ListaMovimientos movimientos={caja.movimientos ?? []} />
        </div>
      </section>

      <MovimientoDialog
        tipo={movimiento}
        onCerrar={() => setMovimiento(null)}
        onRegistrado={(actualizada) => {
          const tipo = movimiento;
          setMovimiento(null);
          setCaja(actualizada);
          toast.success(tipo === "EGRESO" ? "Egreso registrado" : "Ingreso registrado");
        }}
      />

      <CerrarCajaDialog
        open={cerrando}
        onOpenChange={setCerrando}
        caja={caja}
        onCerrada={(final) => {
          setCerrada(final);
          setCaja(null);
          toast.success(`Caja cerrada · ${textoDiferencia(Number(final.diferencia ?? 0))}`);
        }}
      />
    </div>
  );
}

function AbrirCaja({ onAbierta, onYaAbierta }: { onAbierta: (caja: Caja) => void; onYaAbierta: () => void }) {
  const [monto, setMonto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const valor = leerMontoObligatorio(monto);

  const abrir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (valor == null) {
      setError("Escribí con cuánto efectivo arranca la caja (puede ser 0).");
      document.getElementById("caja-monto-inicial")?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      onAbierta(await cajaApi.abrir(valor));
      setMonto("");
    } catch (err) {
      setError(getErrorMessage(err));
      // Otra persona la abrió mientras tanto: se muestra la abierta.
      if (typeof err === "object" && err && "response" in err && (err as { response?: { status?: number } }).response?.status === 409) {
        onYaAbierta();
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section aria-labelledby="abrir-caja-titulo" className={cn(TARJETA_CAJA, "p-5 sm:p-8")} data-testid="caja-sin-abrir">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/15 text-brand-ink">
          <Wallet className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="abrir-caja-titulo" className="text-xl font-semibold">
            No hay una caja abierta
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Abrila al empezar el turno con el efectivo que hay para dar cambio. Las ventas del turno se suman solas.
          </p>
        </div>
      </div>
      <form onSubmit={abrir} className="mt-6 flex flex-col gap-3 sm:max-w-md" noValidate>
        <label htmlFor="caja-monto-inicial" className="text-sm font-medium">
          Monto inicial en efectivo
        </label>
        <Input
          id="caja-monto-inicial"
          inputMode="decimal"
          autoComplete="off"
          placeholder="Ej.: 10.000"
          value={monto}
          aria-invalid={!!monto.trim() && valor == null}
          aria-describedby="caja-monto-inicial-ayuda"
          onChange={(e) => {
            setMonto(e.target.value);
            setError(null);
          }}
          className="h-12 rounded-md text-lg"
        />
        <p id="caja-monto-inicial-ayuda" className="text-xs text-muted-foreground">
          Podés usar punto de miles y coma para los centavos (1.500,50).
        </p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="h-12 rounded-md text-base" disabled={enviando}>
          {enviando ? "Abriendo…" : "Abrir caja"}
        </Button>
      </form>
    </section>
  );
}

function ErrorCarga({ mensaje, onReintentar, className }: { mensaje: string; onReintentar: () => void; className?: string }) {
  return (
    <div className={cn(TARJETA_CAJA, "flex flex-col items-start gap-3", className)}>
      <p role="alert" className="text-sm text-destructive">
        {mensaje}
      </p>
      <Button type="button" variant="outline" className="h-11 rounded-md" onClick={onReintentar}>
        Reintentar
      </Button>
    </div>
  );
}
