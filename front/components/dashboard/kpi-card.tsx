import type { LucideIcon } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { Bone } from "@/components/ui/bone";
import { cn } from "@/lib/utils";

interface KpiCardProps {
  title: string;
  /** Valor ya formateado; `null` mientras carga (muestra un hueso de skeleton). */
  value: string | null;
  icon: LucideIcon;
  /** Tarjeta destacada: relleno dorado con texto casi negro (nunca blanco, por contraste AA). */
  featured?: boolean;
  caption?: string;
  hint?: string;
  /** Id de test para los E2E. */
  testId?: string;
}

/**
 * KPI del dashboard (adaptada de la `KPICard` de Pierini): título, número grande y una bajada.
 * Pierini destaca en azul marino; Platto destaca en dorado.
 */
export function KpiCard({ title, value, icon: Icon, featured = false, caption, hint, testId }: KpiCardProps) {
  return (
    <section
      aria-label={title}
      data-testid={testId}
      className={cn(
        "flex min-w-0 flex-col justify-between rounded-2xl border p-5 sm:p-6",
        featured
          ? "border-primary bg-primary text-primary-foreground shadow-[0_10px_30px_-12px_color-mix(in_oklch,var(--primary),transparent_30%)]"
          : "border-border bg-card text-card-foreground"
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <p
          className={cn(
            "inline-flex items-center gap-1.5 text-sm font-medium",
            featured ? "text-primary-foreground/80" : "text-muted-foreground"
          )}
        >
          {title}
          {hint ? (
            <HelpHint
              label={`Qué significa «${title}»`}
              className={featured ? "text-primary-foreground/80 hover:text-primary-foreground focus-visible:text-primary-foreground focus-visible:ring-primary-foreground/50" : undefined}
            >
              {hint}
            </HelpHint>
          ) : null}
        </p>
        <Icon
          className={cn("size-5 shrink-0", featured ? "text-primary-foreground/60" : "text-brand-ink")}
          strokeWidth={1.6}
          aria-hidden="true"
        />
      </div>
      <div className="mt-5">
        {value === null ? (
          <Bone className={cn("h-10 w-28", featured && "bg-primary-foreground/15")} />
        ) : (
          <p className="truncate text-3xl font-bold leading-none tracking-tight tabular-nums sm:text-4xl">{value}</p>
        )}
        <p
          className={cn(
            "mt-3 min-h-5 text-sm",
            featured ? "text-primary-foreground/80" : "text-muted-foreground"
          )}
        >
          {value === null ? <span className="sr-only">Cargando…</span> : caption}
        </p>
      </div>
    </section>
  );
}
