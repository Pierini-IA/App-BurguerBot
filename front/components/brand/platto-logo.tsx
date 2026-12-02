import { cn } from "@/lib/utils";

/**
 * Isotipo de Platto: un plato visto desde arriba (aro + centro) sobre dorado.
 * El dorado lleva el trazo casi negro, nunca blanco.
 */
export function PlattoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground", className)}
    >
      <svg viewBox="0 0 24 24" className="size-[62%]" fill="none" stroke="currentColor" strokeWidth={2.2}>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="3.6" strokeWidth={2} />
      </svg>
    </span>
  );
}

/** Logo completo. `tone="light"` para usar sobre el marco carbón. */
export function PlattoLogo({
  className,
  tone = "default",
  subtitle,
}: {
  className?: string;
  tone?: "default" | "light";
  subtitle?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <PlattoMark />
      <span className="flex min-w-0 flex-col leading-none">
        <span
          className={cn(
            "text-lg font-semibold tracking-[-0.03em]",
            tone === "light" ? "text-frame-foreground" : "text-foreground"
          )}
        >
          Platto
        </span>
        {subtitle ? (
          <span
            className={cn(
              "mt-1 truncate text-[11px] font-medium",
              tone === "light" ? "text-frame-muted" : "text-muted-foreground"
            )}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
