"use client";

import { useState } from "react";
import { Minus, Plus, Split, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { salonApi, type CobrarRequest, type CobroMesa, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { MEDIOS_PAGO } from "@/lib/pedidos/nuevo-pedido";
import { leerMonto, PROPINAS_SUGERIDAS, propinaDe } from "@/lib/salon/comanda";
import {
  PARTES_MAX,
  PARTES_MIN,
  diferencia,
  dividirEnPartes,
  divisionCompleta,
  montoEditable,
  type ParteCuenta,
} from "@/lib/salon/division";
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
const botonCuadrado =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40 [&_svg]:size-4";

type Propina = (typeof PROPINAS_SUGERIDAS)[number] | "OTRO";
type Division = "IGUALES" | "DISTINTOS";

let siguienteClave = 0;
const nuevaClave = () => `parte-${++siguienteClave}`;

/** Partes iguales para `n`, conservando el medio de pago de las que ya estaban. */
function partesIguales(total: number, n: number, previas: ParteCuenta[], medioPorDefecto: string): ParteCuenta[] {
  return dividirEnPartes(total, n).map((monto, i) => ({
    clave: previas[i]?.clave ?? nuevaClave(),
    medioPago: previas[i]?.medioPago ?? medioPorDefecto,
    monto: montoEditable(monto),
  }));
}

/**
 * Cobro de la mesa: medio de pago y propina. Al confirmar se cierran las comandas y la mesa queda
 * libre. "Dividir la cuenta" (ADR-023) reparte el total en partes iguales o en montos distintos,
 * cada una con su medio de pago; no se puede confirmar hasta que las partes sumen el total.
 */
export function CobrarDialog({ open, onOpenChange, mesa, onCobrada }: CobrarDialogProps) {
  const [medioPago, setMedioPago] = useState("EFECTIVO");
  const [propina, setPropina] = useState<Propina>(0);
  const [otro, setOtro] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [dividida, setDividida] = useState(false);
  const [division, setDivision] = useState<Division>("IGUALES");
  const [partes, setPartes] = useState<ParteCuenta[]>([]);

  const total = Number(mesa.total ?? 0);
  const montoPropina = propina === "OTRO" ? leerMonto(otro) : propinaDe(total, propina);
  const aCobrar = total + (montoPropina ?? 0);

  const montos = partes.map((p) => leerMonto(p.monto));
  const falta = dividida ? diferencia(total, montos) : 0;
  const completa = !dividida || divisionCompleta(total, montos);

  const dividir = () => {
    setDividida(true);
    setDivision("IGUALES");
    setPartes(partesIguales(total, PARTES_MIN, [], medioPago));
    setError(null);
  };

  const noDividir = () => {
    setDividida(false);
    setPartes([]);
    setError(null);
  };

  const elegirDivision = (d: Division) => {
    setDivision(d);
    // Volver a "iguales" reparte de nuevo; pasar a "distintos" deja los montos para editarlos.
    if (d === "IGUALES") setPartes((ps) => partesIguales(total, ps.length, ps, medioPago));
    setError(null);
  };

  const cambiarCantidad = (delta: number) => {
    setPartes((ps) => {
      const n = Math.min(PARTES_MAX, Math.max(PARTES_MIN, ps.length + delta));
      return partesIguales(total, n, ps, medioPago);
    });
  };

  const agregarParte = () => {
    setPartes((ps) =>
      ps.length >= PARTES_MAX ? ps : [...ps, { clave: nuevaClave(), medioPago: "EFECTIVO", monto: montoEditable(Math.max(0, falta ?? 0)) }]
    );
  };

  const quitarParte = (clave: string) => setPartes((ps) => (ps.length <= PARTES_MIN ? ps : ps.filter((p) => p.clave !== clave)));

  const editarParte = (clave: string, cambios: Partial<ParteCuenta>) => {
    setPartes((ps) => ps.map((p) => (p.clave === clave ? { ...p, ...cambios } : p)));
    setError(null);
  };

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (montoPropina == null) {
      setError("Revisá la propina: tiene que ser un monto en pesos.");
      document.getElementById("cobro-propina")?.focus();
      return;
    }
    if (!completa) return;
    const conPropina = montoPropina > 0 ? { propina: montoPropina } : {};
    const cuerpo: CobrarRequest = dividida
      ? { pagos: partes.map((p, i) => ({ medioPago: p.medioPago, monto: montos[i] ?? 0 })), ...conPropina }
      : { medioPago, ...conPropina };
    setEnviando(true);
    setError(null);
    try {
      const cobro = await salonApi.cobrar(mesa.id, cuerpo);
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

          {!dividida ? (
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
              <button
                type="button"
                onClick={dividir}
                disabled={total <= 0}
                className="mt-3 inline-flex h-11 items-center gap-2 rounded-md px-2 text-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40"
              >
                <Split className="size-4" aria-hidden="true" />
                Dividir la cuenta
              </button>
            </fieldset>
          ) : (
            <fieldset className="flex flex-col gap-3" data-testid="division">
              <legend className="mb-2 flex w-full items-center justify-between gap-2 text-sm font-medium">
                Cuenta dividida
              </legend>
              <div role="radiogroup" aria-label="Cómo dividir" className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["IGUALES", "En partes iguales"],
                    ["DISTINTOS", "Montos distintos"],
                  ] as const
                ).map(([valor, etiqueta]) => (
                  <button
                    key={valor}
                    type="button"
                    role="radio"
                    aria-checked={division === valor}
                    onClick={() => elegirDivision(valor)}
                    className={cn(opcion, division === valor ? opcionActiva : opcionInactiva)}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>

              {division === "IGUALES" ? (
                <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                  <span id="cobro-partes-label" className="text-sm">
                    Partes
                  </span>
                  <div className="flex items-center gap-2" role="group" aria-labelledby="cobro-partes-label">
                    <button
                      type="button"
                      className={botonCuadrado}
                      aria-label="Una parte menos"
                      disabled={partes.length <= PARTES_MIN}
                      onClick={() => cambiarCantidad(-1)}
                    >
                      <Minus aria-hidden="true" />
                    </button>
                    <span className="w-8 text-center font-condensed text-2xl font-bold tabular-nums" data-testid="cobro-partes" aria-live="polite">
                      {partes.length}
                    </span>
                    <button
                      type="button"
                      className={botonCuadrado}
                      aria-label="Una parte más"
                      disabled={partes.length >= PARTES_MAX}
                      onClick={() => cambiarCantidad(1)}
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : null}

              <ol aria-label="Partes de la cuenta" className="flex flex-col gap-2">
                {partes.map((p, i) => {
                  const n = i + 1;
                  const invalido = montos[i] == null || (montos[i] ?? 0) <= 0;
                  return (
                    <li key={p.clave} className="flex items-end gap-2" data-testid={`parte-${n}`}>
                      <div className="min-w-0 flex-1">
                        <label htmlFor={`${p.clave}-medio`} className="mb-1 block text-xs text-muted-foreground">
                          Parte {n}: medio de pago
                        </label>
                        <NativeSelect
                          id={`${p.clave}-medio`}
                          value={p.medioPago}
                          onChange={(e) => editarParte(p.clave, { medioPago: e.target.value })}
                          className="h-11"
                        >
                          {MEDIOS_PAGO.map((m) => (
                            <option key={m.valor} value={m.valor}>
                              {m.etiqueta}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="w-28 shrink-0">
                        <label htmlFor={`${p.clave}-monto`} className="mb-1 block text-xs text-muted-foreground">
                          Parte {n}: monto
                        </label>
                        {division === "IGUALES" ? (
                          <output
                            id={`${p.clave}-monto`}
                            className="flex h-11 items-center justify-end rounded-lg border border-border bg-muted/40 px-2.5 font-mono text-sm tabular-nums"
                          >
                            {precioAR.format(montos[i] ?? 0)}
                          </output>
                        ) : (
                          <Input
                            id={`${p.clave}-monto`}
                            inputMode="decimal"
                            autoComplete="off"
                            value={p.monto}
                            aria-invalid={invalido}
                            onChange={(e) => editarParte(p.clave, { monto: e.target.value })}
                            className="h-11 text-right text-base tabular-nums"
                          />
                        )}
                      </div>
                      {division === "DISTINTOS" ? (
                        <button
                          type="button"
                          className={botonCuadrado}
                          aria-label={`Quitar la parte ${n}`}
                          disabled={partes.length <= PARTES_MIN}
                          onClick={() => quitarParte(p.clave)}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ol>

              {division === "DISTINTOS" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-fit"
                  onClick={agregarParte}
                  disabled={partes.length >= PARTES_MAX}
                >
                  <Plus aria-hidden="true" />
                  Agregar una parte
                </Button>
              ) : null}

              <p
                aria-live="polite"
                data-testid="cobro-falta"
                className={cn(
                  "rounded-md px-3 py-2 text-sm font-medium",
                  completa ? "border border-border text-foreground" : "bg-destructive text-destructive-foreground"
                )}
              >
                {falta == null
                  ? "Revisá los montos: tienen que ser números en pesos."
                  : falta > 0
                    ? `Falta asignar ${precioAR.format(falta)}`
                    : falta < 0
                      ? `Sobra ${precioAR.format(-falta)}`
                      : !completa
                        ? "Cada parte tiene que tener un monto mayor a cero."
                        : `Las partes suman ${precioAR.format(total)}: la cuenta está completa.`}
              </p>

              <button
                type="button"
                onClick={noDividir}
                className="inline-flex h-11 w-fit items-center rounded-md px-2 text-sm font-medium text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                No dividir: cobrar todo junto
              </button>
            </fieldset>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Propina{dividida ? " (de toda la mesa)" : ""}</legend>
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
            <Button type="submit" className="h-11" disabled={enviando || !completa}>
              {enviando ? "Cobrando…" : dividida ? `Cobrar en ${partes.length} pagos` : "Cobrar y liberar la mesa"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
