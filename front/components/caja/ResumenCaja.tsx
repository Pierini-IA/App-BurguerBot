"use client";

import type { ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import type { Caja, MovimientoCaja } from "@/lib/api/caja";
import {
  AYUDA_DIFERENCIA,
  AYUDA_ESPERADO,
  AYUDA_VENTAS,
  etiquetaMedio,
  fechaHoraCorta,
  mediosConVentas,
  pesos,
  textoDiferencia,
  tipoDiferencia,
} from "@/lib/caja/caja";
import { cn } from "@/lib/utils";

/** Tarjeta base de la caja: bordes casi rectos, como el resto del panel. */
export const TARJETA_CAJA = "rounded-md border border-border bg-card p-4 text-card-foreground sm:p-5";

/**
 * Números de un turno: efectivo esperado (destacado), ventas, propinas y monto inicial; debajo,
 * las ventas por medio de pago. Sirve para la caja abierta, el cierre y el detalle del historial.
 */
export function TilesCaja({ caja }: { caja: Caja }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={cn(TARJETA_CAJA, "border-frame bg-frame text-frame-foreground")} data-testid="caja-esperado">
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-frame-muted">
            Efectivo esperado
            <HelpHint
              label="Qué es el efectivo esperado"
              className="text-frame-muted hover:text-primary focus-visible:text-primary"
            >
              {AYUDA_ESPERADO}
            </HelpHint>
          </p>
          <p className="mt-3 break-words font-condensed text-4xl font-bold leading-none tabular-nums text-primary">
            {pesos(caja.efectivoEsperado)}
          </p>
          <p className="mt-2 text-xs text-frame-muted">
            {pesos(caja.montoInicial)} inicial + ventas en efectivo + ingresos − egresos
          </p>
        </div>

        <Tile titulo="Ventas del turno" valor={pesos(caja.totalVentas)} ayuda={AYUDA_VENTAS} testId="caja-ventas">
          {caja.pedidos} {caja.pedidos === 1 ? "pedido" : "pedidos"}
        </Tile>
        <Tile titulo="Propinas" valor={pesos(caja.propinas)} testId="caja-propinas">
          Aparte: no suman a las ventas ni al esperado
        </Tile>
        <Tile titulo="Movimientos" valor={`+${pesos(caja.ingresos)} / −${pesos(caja.egresos)}`} testId="caja-movimientos-total">
          Ingresos y egresos de efectivo
        </Tile>
      </div>

      <section aria-labelledby={`medios-${caja.id}`} className={TARJETA_CAJA}>
        <h3 id={`medios-${caja.id}`} className="text-sm font-semibold">
          Ventas por medio de pago
        </h3>
        <dl className="mt-3 divide-y divide-border/60" data-testid="ventas-por-medio">
          {mediosConVentas(caja.ventasPorMedio).map((v) => (
            <div key={v.medioPago} className="flex items-baseline justify-between gap-3 py-2 text-sm">
              <dt className="min-w-0">
                {etiquetaMedio(v.medioPago)}
                <span className="ml-2 text-xs text-muted-foreground">
                  {Number(v.cantidad) === 0
                    ? "parte de cuentas divididas"
                    : `${v.cantidad} ${Number(v.cantidad) === 1 ? "pedido" : "pedidos"}`}
                </span>
              </dt>
              <dd className="font-medium tabular-nums">{pesos(v.total)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function Tile({
  titulo,
  valor,
  ayuda,
  testId,
  children,
}: {
  titulo: string;
  valor: string;
  ayuda?: string;
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div className={TARJETA_CAJA} data-testid={testId}>
      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        {titulo}
        {ayuda ? <HelpHint label={`Qué cuenta «${titulo}»`}>{ayuda}</HelpHint> : null}
      </p>
      <p className="mt-3 break-words text-2xl font-semibold leading-none tracking-tight tabular-nums">{valor}</p>
      {children ? <p className="mt-2 text-xs text-muted-foreground">{children}</p> : null}
    </div>
  );
}

/** Diferencia del arqueo con texto (faltante en rojo, sobrante neutro, "Coincide"). */
export function Diferencia({ valor, className }: { valor: number; className?: string }) {
  const tipo = tipoDiferencia(valor);
  return (
    <span
      data-tipo={tipo}
      className={cn("font-semibold tabular-nums", tipo === "faltante" ? "text-destructive" : "text-foreground", className)}
    >
      {textoDiferencia(valor)}
    </span>
  );
}

/** Resultado del arqueo de una caja cerrada: esperado, contado y diferencia. */
export function ArqueoCaja({ caja }: { caja: Caja }) {
  return (
    <dl className={cn(TARJETA_CAJA, "grid gap-3 sm:grid-cols-3")} data-testid="arqueo">
      <div>
        <dt className="text-xs text-muted-foreground">Efectivo esperado</dt>
        <dd className="mt-1 text-lg font-semibold tabular-nums">{pesos(caja.efectivoEsperado)}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Efectivo contado</dt>
        <dd className="mt-1 text-lg font-semibold tabular-nums">{pesos(caja.efectivoContado)}</dd>
      </div>
      <div>
        <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          Diferencia
          <HelpHint label="Qué es la diferencia">{AYUDA_DIFERENCIA}</HelpHint>
        </dt>
        <dd className="mt-1 text-lg" data-testid="arqueo-diferencia">
          <Diferencia valor={Number(caja.diferencia ?? 0)} />
        </dd>
      </div>
      {caja.observaciones ? (
        <div className="sm:col-span-3">
          <dt className="text-xs text-muted-foreground">Observaciones</dt>
          <dd className="mt-1 text-sm">{caja.observaciones}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** Lista de ingresos y egresos en el orden en que se cargaron. */
export function ListaMovimientos({ movimientos }: { movimientos: MovimientoCaja[] }) {
  if (!movimientos.length) {
    return <p className="py-3 text-sm text-muted-foreground">Todavía no hay ingresos ni egresos.</p>;
  }
  return (
    <ul aria-label="Movimientos de la caja" className="divide-y divide-border/60" data-testid="lista-movimientos">
      {movimientos.map((m) => {
        const ingreso = m.tipo === "INGRESO";
        const Icono = ingreso ? ArrowDownLeft : ArrowUpRight;
        return (
          <li key={m.id} className="flex items-center gap-3 py-2.5 text-sm">
            <Icono className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium">{m.concepto}</p>
              <p className="text-xs text-muted-foreground">
                {ingreso ? "Ingreso" : "Egreso"} · {m.creadoPor} · {fechaHoraCorta(m.creadoEn)}
              </p>
            </div>
            <p className="shrink-0 font-semibold tabular-nums">
              <span className="sr-only">{ingreso ? "Ingreso de " : "Egreso de "}</span>
              <span aria-hidden="true">{ingreso ? "+" : "−"}</span>
              {pesos(m.monto)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
