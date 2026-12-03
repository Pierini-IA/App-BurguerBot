"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Ban, DollarSign, ReceiptText, RefreshCw, ShoppingBag } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { HelpHint } from "@/components/ui/help-hint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useLocal } from "@/lib/context/LocalContext";
import { getErrorMessage } from "@/lib/api/axios";
import { esCancelacion, esPlanSinReportes, reportesApi } from "@/lib/api/reportes";
import { precioAR } from "@/lib/pedidos/formato";
import {
  PRESETS,
  etiquetaRango,
  periodoAnterior,
  rangoDePreset,
  serieDiaria,
  serieMensual,
  serieSemanal,
  validarRango,
  type PresetRango,
  type PuntoAgrupado,
  type PuntoDiario,
} from "@/lib/reportes/periodos";
import type { ProductoTop, RangoFechas, ReporteComparacion, ReporteDashboard, ReporteVentas } from "@/types/reportes";
import { KpiCard, REPORT_CARD } from "./kpi-card";
import { LeyendaComparacion, VentasAgrupadasChart, VentasDiariasChart } from "./ventas-chart";
import { TopProductos } from "./top-productos";
import { ComparacionPeriodos } from "./comparacion-periodos";
import { PlanPremium } from "./plan-premium";
import { ReportesSkeleton } from "./reportes-skeleton";
import { PropinasSalon } from "./propinas-salon";

const AYUDA_INGRESOS =
  "Suma el total de los pedidos confirmados, en preparación, listos, en camino y entregados. No cuentan los pendientes (todavía no aceptados) ni los cancelados. Es la misma cuenta que el dashboard del día.";

type Vista = "dia" | "semana" | "mes";

interface Datos {
  dashboard: ReporteDashboard;
  comparacion: ReporteComparacion;
  diarias: ReporteVentas[];
  diariasAnterior: ReporteVentas[];
  top: ProductoTop[];
}

type Resultado<T> = { clave: string } & ({ ok: true; datos: T } | { ok: false; premium: boolean; mensaje: string });

function fallo(clave: string, e: unknown): Resultado<never> {
  return { clave, ok: false, premium: esPlanSinReportes(e), mensaje: getErrorMessage(e) || "No se pudieron cargar los reportes." };
}

export function ReportesView() {
  const { planSuscripcion, miLocal } = useLocal();

  const [preset, setPreset] = useState<PresetRango>("30d");
  const [rango, setRango] = useState<RangoFechas>(() => rangoDePreset("30d"));
  const [borrador, setBorrador] = useState<RangoFechas>(rango);
  const [errorRango, setErrorRango] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [vista, setVista] = useState<Vista>("dia");

  const anterior = useMemo(() => periodoAnterior(rango), [rango]);
  const clave = `${rango.desde}|${rango.hasta}|${recarga}`;

  // ---- Datos principales del rango (KPIs, diario, ranking, comparación) ----
  const [resultado, setResultado] = useState<Resultado<Datos> | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const opts = { signal: ctrl.signal };
    Promise.all([
      reportesApi.getDashboard(rango, opts),
      reportesApi.compararPeriodos(rango, anterior, opts),
      reportesApi.getVentasDiarias(rango, opts),
      reportesApi.getVentasDiarias(anterior, opts),
      reportesApi.getTopProductos(rango, 8, opts),
    ])
      .then(([dashboard, comparacion, diarias, diariasAnterior, top]) =>
        setResultado({ clave, ok: true, datos: { dashboard, comparacion, diarias, diariasAnterior, top } })
      )
      .catch((e) => {
        if (!esCancelacion(e)) setResultado(fallo(clave, e));
      });
    return () => ctrl.abort();
  }, [clave, rango, anterior]);

  // ---- Vista semanal (mes de «hasta») o mensual (año de «hasta»), a demanda ----
  const fin = new Date(`${rango.hasta}T00:00:00`);
  const anio = fin.getFullYear();
  const mes = fin.getMonth() + 1;
  const claveAgrupada = vista === "dia" ? null : `${vista}|${anio}|${mes}|${recarga}`;
  const [agrupado, setAgrupado] = useState<Resultado<PuntoAgrupado[]> | null>(null);

  useEffect(() => {
    if (!claveAgrupada) return;
    const ctrl = new AbortController();
    const pedido =
      vista === "semana"
        ? reportesApi.getVentasSemanales(anio, mes, { signal: ctrl.signal }).then((d) => serieSemanal(anio, mes, d))
        : reportesApi.getVentasMensuales(anio, { signal: ctrl.signal }).then((d) => serieMensual(anio, d));
    pedido
      .then((datos) => setAgrupado({ clave: claveAgrupada, ok: true, datos }))
      .catch((e) => {
        if (!esCancelacion(e)) setAgrupado(fallo(claveAgrupada, e));
      });
    return () => ctrl.abort();
  }, [claveAgrupada, vista, anio, mes]);

  const actual = resultado?.clave === clave ? resultado : null;
  const cargando = actual === null;
  const premium = actual !== null && !actual.ok && actual.premium;

  const elegirPreset = (p: PresetRango) => {
    setPreset(p);
    setErrorRango(null);
    if (p === "personalizado") {
      setBorrador(rango);
      return;
    }
    const nuevo = rangoDePreset(p);
    setRango(nuevo);
    setBorrador(nuevo);
  };

  const aplicarPersonalizado = (e: FormEvent) => {
    e.preventDefault();
    const err = validarRango(borrador);
    setErrorRango(err);
    if (!err) setRango(borrador);
  };

  const header = (
    <SectionHeader
      eyebrow="Local"
      title="Reportes"
      icon={BarChart3}
      description="Cuánto vendiste, qué productos salen más y cómo te fue contra el período anterior."
      actions={
        premium ? undefined : (
          <Button variant="outline" size="lg" onClick={() => setRecarga((n) => n + 1)} disabled={cargando}>
            <RefreshCw className={cn(cargando && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            Actualizar
          </Button>
        )
      }
    />
  );

  if (premium) {
    return (
      <>
        {header}
        <PlanPremium planActual={miLocal?.planNombre ?? planSuscripcion} />
      </>
    );
  }

  const actualLabel = etiquetaRango(rango);
  const anteriorLabel = etiquetaRango(anterior);

  return (
    <>
      {header}

      {/* Selector de rango */}
      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p id="rango-label" className="mb-2 text-xs font-medium text-muted-foreground">
            Rango de fechas
          </p>
          <div role="group" aria-labelledby="rango-label" className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
            {[...PRESETS, { id: "personalizado" as const, label: "Personalizado" }].map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => elegirPreset(p.id)}
                className={cn(
                  "h-8 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  preset === p.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {preset === "personalizado" ? (
          <form onSubmit={aplicarPersonalizado} className="flex flex-wrap items-end gap-2" noValidate>
            <div className="grid gap-1.5">
              <Label htmlFor="rango-desde" className="text-xs text-muted-foreground">Desde</Label>
              <Input
                id="rango-desde"
                type="date"
                value={borrador.desde}
                max={borrador.hasta || undefined}
                onChange={(e) => setBorrador((b) => ({ ...b, desde: e.target.value }))}
                aria-invalid={!!errorRango}
                aria-describedby={errorRango ? "rango-error" : undefined}
                className="w-40"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rango-hasta" className="text-xs text-muted-foreground">Hasta</Label>
              <Input
                id="rango-hasta"
                type="date"
                value={borrador.hasta}
                min={borrador.desde || undefined}
                onChange={(e) => setBorrador((b) => ({ ...b, hasta: e.target.value }))}
                aria-invalid={!!errorRango}
                aria-describedby={errorRango ? "rango-error" : undefined}
                className="w-40"
              />
            </div>
            <Button type="submit" size="lg">Aplicar</Button>
            {errorRango ? (
              <p id="rango-error" role="alert" className="basis-full text-sm text-destructive">
                {errorRango}
              </p>
            ) : null}
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{actualLabel}</span> · comparado con {anteriorLabel}
          </p>
        )}
      </div>

      {cargando ? (
        <ReportesSkeleton />
      ) : !actual.ok ? (
        <div role="alert" className={cn(REPORT_CARD, "flex flex-col items-center gap-3 py-12 text-center")}>
          <AlertTriangle className="size-8 text-destructive" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="text-lg font-semibold">No se pudieron cargar los reportes</h2>
          <p className="max-w-md text-sm text-muted-foreground">{actual.mensaje}</p>
          <Button onClick={() => setRecarga((n) => n + 1)}>Reintentar</Button>
        </div>
      ) : (
        <Contenido
          datos={actual.datos}
          rango={rango}
          actualLabel={actualLabel}
          anteriorLabel={anteriorLabel}
          vista={vista}
          setVista={setVista}
          agrupado={claveAgrupada && agrupado?.clave === claveAgrupada ? agrupado : null}
          tituloAgrupado={
            vista === "semana"
              ? `Semanas de ${fin.toLocaleDateString("es-AR", { month: "long", year: "numeric" })}`
              : `Meses de ${anio}`
          }
        />
      )}
    </>
  );
}

function Contenido({
  datos,
  rango,
  actualLabel,
  anteriorLabel,
  vista,
  setVista,
  agrupado,
  tituloAgrupado,
}: {
  datos: Datos;
  rango: RangoFechas;
  actualLabel: string;
  anteriorLabel: string;
  vista: Vista;
  setVista: (v: Vista) => void;
  agrupado: Resultado<PuntoAgrupado[]> | null;
  tituloAgrupado: string;
}) {
  const { dashboard, comparacion, diarias, diariasAnterior, top } = datos;
  const previo = comparacion.periodo2;
  const serie = useMemo(() => serieDiaria(rango, diarias, diariasAnterior), [rango, diarias, diariasAnterior]);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          featured
          title="Ingresos"
          icon={DollarSign}
          value={precioAR.format(dashboard.totalVentas)}
          actual={dashboard.totalVentas}
          anterior={previo.totalVentas}
          hint={AYUDA_INGRESOS}
        />
        <KpiCard
          title="Pedidos con ingreso"
          icon={ShoppingBag}
          value={dashboard.totalPedidos.toLocaleString("es-AR")}
          actual={dashboard.totalPedidos}
          anterior={previo.totalPedidos}
          hint="Pedidos que suman a los ingresos: todos salvo los pendientes y los cancelados."
        />
        <KpiCard
          title="Ticket promedio"
          icon={ReceiptText}
          value={precioAR.format(dashboard.promedioTicket)}
          actual={dashboard.promedioTicket}
          anterior={previo.promedioTicket}
          hint="Ingresos divididos por los pedidos con ingreso."
        />
        <KpiCard
          title="Cancelados"
          icon={Ban}
          value={dashboard.pedidosCancelados.toLocaleString("es-AR")}
          actual={dashboard.pedidosCancelados}
          anterior={previo.pedidosCancelados}
          invertir
          hint="Pedidos cancelados en el rango. No suman a los ingresos; que bajen es bueno."
        />
      </div>

      <section className={REPORT_CARD} aria-labelledby="ventas-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 id="ventas-title" className="text-lg font-semibold tracking-tight">
                Ventas
              </h2>
              <HelpHint label="Qué ventas se cuentan">{AYUDA_INGRESOS}</HelpHint>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {vista === "dia" ? `Por día, ${actualLabel}` : tituloAgrupado}
            </p>
          </div>
          <div role="group" aria-label="Agrupar ventas por" className="inline-flex shrink-0 gap-1 self-start rounded-lg bg-muted p-1">
            {(
              [
                ["dia", "Día"],
                ["semana", "Semana"],
                ["mes", "Mes"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={vista === id}
                onClick={() => setVista(id)}
                className={cn(
                  "h-7 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  vista === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5">
          {vista === "dia" ? (
            <GraficoDiario serie={serie} actualLabel={actualLabel} />
          ) : agrupado === null ? (
            <div role="status" aria-busy="true" className="relative h-72 animate-pulse rounded-xl bg-muted-foreground/10 motion-reduce:animate-none sm:h-80">
              <span className="sr-only">Cargando ventas…</span>
            </div>
          ) : !agrupado.ok ? (
            <p role="alert" className="py-16 text-center text-sm text-muted-foreground">
              No se pudieron cargar las ventas agrupadas: {agrupado.mensaje}
            </p>
          ) : (
            <GraficoAgrupado puntos={agrupado.datos} titulo={tituloAgrupado} />
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopProductos productos={top} />
        <ComparacionPeriodos comparacion={comparacion} actualLabel={actualLabel} anteriorLabel={anteriorLabel} />
      </div>

      <PropinasSalon rango={rango} />
    </div>
  );
}

function GraficoDiario({ serie, actualLabel }: { serie: PuntoDiario[]; actualLabel: string }) {
  const total = serie.reduce((s, p) => s + p.ventas, 0);
  const totalAnterior = serie.reduce((s, p) => s + p.ventasAnterior, 0);
  const mejor = serie.reduce<PuntoDiario | null>((m, p) => (p.ventas > (m?.ventas ?? 0) ? p : m), null);
  const resumen =
    total === 0
      ? `No hubo ventas entre ${actualLabel}. En el período anterior se vendieron ${precioAR.format(totalAnterior)}.`
      : `Ventas por día entre ${actualLabel}: ${precioAR.format(total)} en total, contra ${precioAR.format(totalAnterior)} del período anterior. El mejor día fue el ${mejor?.etiquetaLarga} con ${precioAR.format(mejor?.ventas ?? 0)}.`;

  return (
    <figure className="relative">
      <figcaption className="sr-only">{resumen} El detalle día por día está en «Ver datos en tabla».</figcaption>
      {total === 0 && totalAnterior === 0 ? (
        <SinVentas />
      ) : (
        <>
          <LeyendaComparacion />
          <div className="mt-3">
            <VentasDiariasChart datos={serie} rangoLabel="Actual" anteriorLabel="Anterior" />
          </div>
        </>
      )}
      <TablaDatos titulo="Ventas por día">
        <thead>
          <tr>
            <th scope="col">Día</th>
            <th scope="col">Ventas</th>
            <th scope="col">Pedidos</th>
            <th scope="col">Ventas período anterior</th>
          </tr>
        </thead>
        <tbody>
          {serie.map((p) => (
            <tr key={p.fecha}>
              <th scope="row" className="capitalize">{p.etiquetaLarga}</th>
              <td>{precioAR.format(p.ventas)}</td>
              <td>{p.pedidos}</td>
              <td>{precioAR.format(p.ventasAnterior)}</td>
            </tr>
          ))}
        </tbody>
      </TablaDatos>
    </figure>
  );
}

function GraficoAgrupado({ puntos, titulo }: { puntos: PuntoAgrupado[]; titulo: string }) {
  const total = puntos.reduce((s, p) => s + p.ventas, 0);
  const mejor = puntos.reduce<PuntoAgrupado | null>((m, p) => (p.ventas > (m?.ventas ?? 0) ? p : m), null);
  return (
    <figure className="relative">
      <figcaption className="sr-only">
        {total === 0
          ? `${titulo}: sin ventas.`
          : `${titulo}: ${precioAR.format(total)} en total. El mejor fue ${mejor?.etiquetaLarga} con ${precioAR.format(mejor?.ventas ?? 0)}.`}{" "}
        El detalle está en «Ver datos en tabla».
      </figcaption>
      {total === 0 ? <SinVentas /> : <VentasAgrupadasChart datos={puntos} />}
      {puntos.length > 0 ? (
        <TablaDatos titulo={titulo}>
          <thead>
            <tr>
              <th scope="col">Período</th>
              <th scope="col">Ventas</th>
              <th scope="col">Pedidos</th>
              <th scope="col">Ticket promedio</th>
            </tr>
          </thead>
          <tbody>
            {puntos.map((p) => (
              <tr key={p.clave}>
                <th scope="row" className="capitalize">{p.etiquetaLarga}</th>
                <td>{precioAR.format(p.ventas)}</td>
                <td>{p.pedidos}</td>
                <td>{precioAR.format(p.ticket)}</td>
              </tr>
            ))}
          </tbody>
        </TablaDatos>
      ) : null}
    </figure>
  );
}

function SinVentas() {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-center">
      <BarChart3 className="size-8 text-muted-foreground/50" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-sm font-medium">Sin ventas en este período</p>
      <p className="max-w-xs text-xs text-muted-foreground">Probá con un rango más amplio o revisá que los pedidos estén confirmados.</p>
    </div>
  );
}

/** Tabla de datos del gráfico, plegada por defecto (alternativa accesible y para copiar números). */
function TablaDatos({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group mt-4 border-t border-border pt-3">
      <summary className="inline-flex select-none items-center gap-1 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
        <span className="group-open:hidden">Ver datos en tabla</span>
        <span className="hidden group-open:inline">Ocultar tabla</span>
      </summary>
      <div className="relative mt-3 max-h-80 overflow-auto">
        <table className="w-full text-sm [&_td]:py-1.5 [&_td]:text-right [&_td]:tabular-nums [&_th]:py-1.5 [&_th]:pr-3 [&_th]:text-left [&_th]:font-medium [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-card [&_thead_th]:text-xs [&_thead_th]:text-muted-foreground [&_thead_th:not(:first-child)]:text-right [&_tr]:border-b [&_tr]:border-border/60">
          <caption className="sr-only">{titulo}</caption>
          {children}
        </table>
      </div>
    </details>
  );
}
