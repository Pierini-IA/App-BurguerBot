"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PuntoUso } from "@/lib/uso/mes";

/*
 * Mismo criterio de color que el gráfico de reportes: conversaciones en `--brand-ink` (dorado de
 * texto, ≥3:1 sobre la tarjeta en claro y oscuro) y pedidos del bot en un gris neutro propio. Las
 * dos series además se distinguen por la leyenda, el tooltip y la tabla de datos.
 */
const SERIE_CONVERSACIONES = "var(--brand-ink)";
const SERIE_PEDIDOS = "var(--serie-pedidos)";
const VARS_SERIES = "[--serie-pedidos:oklch(0.56_0.01_80)] dark:[--serie-pedidos:oklch(0.78_0.02_80)]";
const GRILLA = "var(--border)";
const EJE = "var(--muted-foreground)";

const ejeComun = {
  tick: { fill: EJE, fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const;

/** Barras por día: conversaciones y pedidos del bot. */
export function UsoDiarioChart({ datos }: { datos: PuntoUso[] }) {
  return (
    <div className={`h-64 w-full sm:h-72 ${VARS_SERIES}`} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={datos} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} barGap={1} barCategoryGap="18%" accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke={GRILLA} />
          <XAxis dataKey="etiqueta" {...ejeComun} interval="preserveStartEnd" minTickGap={8} />
          <YAxis {...ejeComun} width={44} allowDecimals={false} />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={(props) => <TooltipUso {...props} />} />
          <Bar dataKey="conversaciones" name="Conversaciones" fill={SERIE_CONVERSACIONES} radius={[1, 1, 0, 0]} maxBarSize={18} isAnimationActive={false} />
          <Bar dataKey="pedidosBot" name="Pedidos por el bot" fill={SERIE_PEDIDOS} radius={[1, 1, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LeyendaUso() {
  return (
    <ul className={`flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground ${VARS_SERIES}`}>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="size-2.5 rounded-[1px]" style={{ background: SERIE_CONVERSACIONES }} />
        Conversaciones
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="size-2.5 rounded-[1px]" style={{ background: SERIE_PEDIDOS }} />
        Pedidos por el bot
      </li>
    </ul>
  );
}

type PropsTooltip = { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> };

function TooltipUso({ active, payload }: PropsTooltip) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as PuntoUso;
  return (
    <div className={`min-w-44 rounded-sm border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ${VARS_SERIES}`}>
      <p className="font-semibold first-letter:uppercase">{p.etiquetaLarga}</p>
      <dl className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="size-2 rounded-[1px]" style={{ background: SERIE_CONVERSACIONES }} />
            Conversaciones
          </dt>
          <dd className="font-semibold tabular-nums">{p.conversaciones}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="size-2 rounded-[1px]" style={{ background: SERIE_PEDIDOS }} />
            Pedidos por el bot
          </dt>
          <dd className="font-semibold tabular-nums">{p.pedidosBot}</dd>
        </div>
      </dl>
    </div>
  );
}
