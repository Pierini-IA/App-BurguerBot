import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { HelpHint } from "@/components/ui/help-hint";
import { variacion } from "@/lib/reportes/periodos";

/** Tarjeta base de la pantalla de reportes (misma familia que las del resto del panel). */
export const REPORT_CARD = "rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-6";

interface KpiCardProps {
  title: string;
  /** Valor ya formateado. */
  value: string;
  icon: LucideIcon;
  /** Valores crudos para calcular la tendencia contra el período anterior. */
  actual: number;
  anterior?: number;
  /** `true` si que suba es malo (ej. cancelaciones). */
  invertir?: boolean;
  /** Tarjeta destacada en carbón con el número en dorado. */
  featured?: boolean;
  hint?: string;
}

/**
 * KPI con tendencia contra el período anterior de igual duración (estilo Pierini, dorado en
 * lugar de naranja). La tendencia nunca es solo color: lleva flecha, signo y texto.
 */
export function KpiCard({ title, value, icon: Icon, actual, anterior, invertir = false, featured = false, hint }: KpiCardProps) {
  return (
    <div
      className={cn(
        REPORT_CARD,
        "flex flex-col justify-between",
        featured && "border-frame bg-frame text-frame-foreground"
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <p className={cn("inline-flex items-center gap-1.5 text-sm font-medium", featured ? "text-frame-muted" : "text-muted-foreground")}>
          {title}
          {hint ? (
            <HelpHint
              label={`Qué cuenta «${title}»`}
              className={featured ? "text-frame-muted hover:text-primary focus-visible:text-primary" : undefined}
            >
              {hint}
            </HelpHint>
          ) : null}
        </p>
        <Icon className={cn("size-5 shrink-0", featured ? "text-primary" : "text-muted-foreground/60")} strokeWidth={1.6} aria-hidden="true" />
      </div>
      <div className="mt-5">
        <p
          className={cn(
            "break-words text-3xl font-semibold leading-none tracking-tight tabular-nums xl:text-4xl",
            featured ? "text-primary" : "text-foreground"
          )}
        >
          {value}
        </p>
        <div className="mt-3 min-h-5">
          <Tendencia actual={actual} anterior={anterior} invertir={invertir} featured={featured} />
        </div>
      </div>
    </div>
  );
}

function Tendencia({ actual, anterior, invertir, featured }: { actual: number; anterior?: number; invertir: boolean; featured: boolean }) {
  const muted = featured ? "text-frame-muted" : "text-muted-foreground";
  if (anterior === undefined) return null;
  const delta = variacion(actual, anterior);
  if (delta === null) {
    return <p className={cn("text-xs", muted)}>{actual > 0 ? "Sin datos del período anterior" : "Sin movimiento en ambos períodos"}</p>;
  }
  if (delta === 0) {
    return (
      <p className={cn("inline-flex items-center gap-1 text-xs", muted)}>
        <Minus className="size-3.5" aria-hidden="true" /> Igual que el período anterior
      </p>
    );
  }
  const sube = delta > 0;
  const bueno = invertir ? !sube : sube;
  const Icon = sube ? ArrowUpRight : ArrowDownRight;
  const color = featured
    ? bueno ? "text-emerald-300" : "text-red-300"
    : bueno ? "text-emerald-700 dark:text-emerald-400" : "text-destructive";
  return (
    <p className="inline-flex flex-wrap items-center gap-x-1 text-xs">
      <span className={cn("inline-flex items-center gap-0.5 font-semibold tabular-nums", color)}>
        <Icon className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
        {sube ? "+" : "−"}
        {Math.abs(delta).toLocaleString("es-AR")}%
      </span>
      <span className={muted}>vs. período anterior</span>
    </p>
  );
}
