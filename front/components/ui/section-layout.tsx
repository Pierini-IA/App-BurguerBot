import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Ancho y espaciado compartidos del contenido de cada sección del panel. */
export const sectionContentClass = "mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8";

/**
 * Encabezado de sección estilo Pierini: eyebrow en dorado, título, barra de acento y bajada.
 * El dorado se usa solo acá y en la acción principal (acento escaso).
 */
export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
  icon: Icon,
}: {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <header className="mb-6 border-b border-border/60 pb-6 sm:mb-8 sm:pb-7">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            {Icon ? (
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-ink">
                <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </span>
            ) : null}
            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-brand-ink">{eyebrow}</p>
          </div>
          <h1 className="mt-4 break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h1>
          <div aria-hidden="true" className="mt-3 h-[3px] w-9 rounded-full bg-primary" />
          {description ? <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap gap-2 sm:pb-1">{actions}</div> : null}
      </div>
    </header>
  );
}
