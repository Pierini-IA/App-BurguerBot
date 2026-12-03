import { cn } from "@/lib/utils";

/**
 * Isotipo de Platto: un plato visto desde arriba con tenedor y cuchillo apoyados, y la cola de
 * un globo de chat (el pedido entra por el chat y termina en el plato). Sobre dorado, con el
 * trazo casi negro, nunca blanco.
 */
export function PlattoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground", className)}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-[72%]"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.07 15.5A8 8 0 1 1 9.26 19.02L4.2 21z" strokeWidth={2} />
        <path d="M8.4 6.9v2.5a1.4 1.4 0 0 0 2.8 0V6.9M9.8 6.9v9.4" strokeWidth={1.6} />
        <path d="M13.9 16.3V6.7c1.5.9 2 2.9 2 5.1h-2" strokeWidth={1.6} />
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
