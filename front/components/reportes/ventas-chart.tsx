"use client";

import { useId } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { precioAR } from "@/lib/pedidos/formato";
import type { PuntoAgrupado, PuntoDiario } from "@/lib/reportes/periodos";

/*
 * Colores: la serie actual usa `--brand-ink` (dorado de texto: ≥3:1 sobre la tarjeta en claro y
 * en oscuro, a diferencia del dorado de superficie que en claro queda en ~1.6:1). El período
 * anterior va en un gris neutro propio (`--serie-anterior`, ver `VARS_SERIES`) y además punteado,
 * así que no depende solo del color. Validado con el script de la guía de dataviz: ΔE ≥ 15 entre
 * series y ≥ 3:1 contra la tarjeta en ambos modos (el gris falla a propósito el piso de croma:
 * es la referencia neutra, no una serie categórica).
 */
const SERIE_ACTUAL = "var(--brand-ink)";
const SERIE_ANTERIOR = "var(--serie-anterior)";
const VARS_SERIES = "[--serie-anterior:oklch(0.64_0.01_80)] dark:[--serie-anterior:oklch(0.74_0.02_80)]";
const GRILLA = "var(--border)";
const EJE = "var(--muted-foreground)";

const compacto = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });
const formatoEje = (v: number) => (v === 0 ? "$0" : `$${compacto.format(v)}`);

const ejeComun = {
  tick: { fill: EJE, fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const;

/** Línea de ventas diarias del rango con el período anterior punteado detrás. */
export function VentasDiariasChart({ datos, rangoLabel, anteriorLabel }: { datos: PuntoDiario[]; rangoLabel: string; anteriorLabel: string }) {
  const gradId = useId().replace(/:/g, "");
  const muchos = datos.length > 31;

  return (
    <div className={`h-72 w-full sm:h-80 ${VARS_SERIES}`} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={datos} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIE_ACTUAL} stopOpacity={0.22} />
              <stop offset="100%" stopColor={SERIE_ACTUAL} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRILLA} strokeDasharray="0" />
          <XAxis dataKey="etiqueta" {...ejeComun} minTickGap={muchos ? 24 : 12} interval="preserveStartEnd" />
          <YAxis {...ejeComun} width={56} tickFormatter={formatoEje} allowDecimals={false} />
          <Tooltip
            cursor={{ stroke: EJE, strokeWidth: 1, strokeDasharray: "3 3" }}
            content={(props) => <TooltipDiario {...props} rangoLabel={rangoLabel} anteriorLabel={anteriorLabel} />}
          />
          <Line
            type="monotone"
            dataKey="ventasAnterior"
            name="Período anterior"
            stroke={SERIE_ANTERIOR}
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            activeDot={{ r: 4, fill: SERIE_ANTERIOR, stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="ventas"
            name="Período actual"
            stroke={SERIE_ACTUAL}
            strokeWidth={2}
            fill={`url(#${gradId})`}
            dot={datos.length <= 14 ? { r: 3, fill: SERIE_ACTUAL, stroke: "var(--card)", strokeWidth: 2 } : false}
            activeDot={{ r: 5, fill: SERIE_ACTUAL, stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Barras de ventas por semana o por mes (una sola serie). */
export function VentasAgrupadasChart({ datos }: { datos: PuntoAgrupado[] }) {
  return (
    <div className="h-72 w-full sm:h-80" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={datos} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%" accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke={GRILLA} />
          <XAxis dataKey="etiqueta" {...ejeComun} />
          <YAxis {...ejeComun} width={56} tickFormatter={formatoEje} allowDecimals={false} />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={(props) => <TooltipAgrupado {...props} />} />
          <Bar dataKey="ventas" name="Ventas" fill={SERIE_ACTUAL} radius={[2, 2, 0, 0]} maxBarSize={48} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Leyenda HTML (las dos series se distinguen también por el trazo). */
export function LeyendaComparacion() {
  return (
    <ul className={`flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground ${VARS_SERIES}`}>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="h-0.5 w-5 rounded-full" style={{ background: SERIE_ACTUAL }} />
        Período actual
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="w-5 border-t-2 border-dashed" style={{ borderColor: SERIE_ANTERIOR }} />
        Período anterior
      </li>
    </ul>
  );
}

/** Lo único que leen los tooltips de las props que pasa Recharts. */
type PropsTooltip = { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> };

const CAJA_TOOLTIP = "min-w-44 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md";

function TooltipDiario({
  active,
  payload,
  rangoLabel,
  anteriorLabel,
}: PropsTooltip & { rangoLabel: string; anteriorLabel: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as PuntoDiario;
  return (
    <div className={CAJA_TOOLTIP}>
      <p className="font-semibold capitalize">{p.etiquetaLarga}</p>
      <dl className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: SERIE_ACTUAL }} />
            {rangoLabel}
          </dt>
          <dd className="font-semibold tabular-nums">
            {precioAR.format(p.ventas)} · {p.pedidos} ped.
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="w-3 border-t-2 border-dashed" style={{ borderColor: SERIE_ANTERIOR }} />
            {anteriorLabel}
          </dt>
          <dd className="tabular-nums">
            {precioAR.format(p.ventasAnterior)} · {p.pedidosAnterior} ped.
          </dd>
        </div>
      </dl>
    </div>
  );
}

function TooltipAgrupado({ active, payload }: PropsTooltip) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as PuntoAgrupado;
  return (
    <div className={CAJA_TOOLTIP}>
      <p className="font-semibold capitalize">{p.etiquetaLarga}</p>
      <p className="mt-1 text-base font-semibold tabular-nums">{precioAR.format(p.ventas)}</p>
      <p className="text-muted-foreground tabular-nums">
        {p.pedidos} pedido{p.pedidos === 1 ? "" : "s"} · ticket {precioAR.format(p.ticket)}
      </p>
    </div>
  );
}
