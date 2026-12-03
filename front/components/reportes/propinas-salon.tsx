"use client";

import { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { getErrorMessage } from "@/lib/api/axios";
import { esCancelacion, reportesApi } from "@/lib/api/reportes";
import { precioAR } from "@/lib/pedidos/formato";
import type { RangoFechas, ReportePropinas } from "@/types/reportes";
import { REPORT_CARD } from "./kpi-card";

type Estado = { clave: string } & ({ ok: true; datos: ReportePropinas } | { ok: false; mensaje: string });

const porcentaje = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;

/**
 * Propinas del salón en el rango (ADR-023): total, mesas que dejaron propina, % promedio y una
 * tabla por mozo. Sale de los cobros de las mesas (`pagos_mesa`); el mozo es el que abrió la mesa.
 */
export function PropinasSalon({ rango }: { rango: RangoFechas }) {
  const { desde, hasta } = rango;
  const clave = `${desde}|${hasta}`;
  const [estado, setEstado] = useState<Estado | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    reportesApi
      .getPropinas({ desde, hasta }, { signal: ctrl.signal })
      .then((datos) => setEstado({ clave, ok: true, datos }))
      .catch((e) => {
        if (!esCancelacion(e)) setEstado({ clave, ok: false, mensaje: getErrorMessage(e) });
      });
    return () => ctrl.abort();
  }, [clave, desde, hasta]);

  const actual = estado?.clave === clave ? estado : null;

  return (
    <section className={REPORT_CARD} aria-labelledby="propinas-title" data-testid="reporte-propinas">
      <div className="flex items-center gap-2">
        <h2 id="propinas-title" className="text-lg font-semibold tracking-tight">
          Propinas
        </h2>
        <HelpHint label="De dónde salen las propinas">
          Las propinas que se cargaron al cobrar las mesas del salón en el rango. El mozo es el que abrió la mesa. El %
          promedio cuenta solo las mesas que dejaron propina.
        </HelpHint>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Lo que dejaron las mesas del salón, por mozo.</p>

      {actual === null ? (
        <div role="status" aria-busy="true" className="mt-5 h-32 animate-pulse rounded-md bg-muted-foreground/10 motion-reduce:animate-none">
          <span className="sr-only">Cargando propinas…</span>
        </div>
      ) : !actual.ok ? (
        <p role="alert" className="mt-5 text-sm text-muted-foreground">
          No se pudieron cargar las propinas: {actual.mensaje}
        </p>
      ) : actual.datos.mesasCobradas === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-2 py-4 text-center">
          <HandCoins className="size-8 text-muted-foreground/50" strokeWidth={1.5} aria-hidden="true" />
          <p className="text-sm text-muted-foreground">No se cobraron mesas del salón en este rango.</p>
        </div>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Total de propinas</dt>
              <dd className="mt-1 font-condensed text-2xl font-bold tabular-nums" data-testid="propinas-total">
                {precioAR.format(actual.datos.totalPropinas)}
              </dd>
            </div>
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Mesas con propina</dt>
              <dd className="mt-1 font-condensed text-2xl font-bold tabular-nums">
                {actual.datos.mesasConPropina} <span className="text-sm font-normal text-muted-foreground">de {actual.datos.mesasCobradas}</span>
              </dd>
            </div>
            <div className="col-span-2 rounded-md border border-border p-3 sm:col-span-1">
              <dt className="text-xs text-muted-foreground">Propina promedio</dt>
              <dd className="mt-1 font-condensed text-2xl font-bold tabular-nums">{porcentaje(actual.datos.porcentajePromedio)}</dd>
            </div>
          </dl>

          <div className="mt-5 overflow-x-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50" tabIndex={0} role="region" aria-label="Tabla de propinas por mozo">
            <table className="w-full min-w-[420px] text-sm [&_td]:py-2 [&_td]:text-right [&_td]:tabular-nums [&_th]:py-2 [&_th]:pr-3 [&_th]:text-left [&_tr]:border-b [&_tr]:border-border/60">
              <caption className="sr-only">Propinas por mozo</caption>
              <thead>
                <tr className="text-xs text-muted-foreground [&_th:not(:first-child)]:text-right">
                  <th scope="col" className="font-medium">Mozo</th>
                  <th scope="col" className="font-medium">Propinas</th>
                  <th scope="col" className="font-medium">Mesas</th>
                  <th scope="col" className="font-medium">Con propina</th>
                  <th scope="col" className="font-medium">% promedio</th>
                </tr>
              </thead>
              <tbody>
                {actual.datos.porMozo.map((m) => (
                  <tr key={m.mozo ?? "sin-mozo"}>
                    <th scope="row" className="font-medium">
                      {m.mozo ?? <span className="text-muted-foreground">Sin registrar</span>}
                    </th>
                    <td>{precioAR.format(m.totalPropinas)}</td>
                    <td>{m.mesasCobradas}</td>
                    <td>{m.mesasConPropina}</td>
                    <td>{porcentaje(m.porcentajePromedio)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <th scope="row">Total</th>
                  <td>{precioAR.format(actual.datos.totalPropinas)}</td>
                  <td>{actual.datos.mesasCobradas}</td>
                  <td>{actual.datos.mesasConPropina}</td>
                  <td>{porcentaje(actual.datos.porcentajePromedio)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
