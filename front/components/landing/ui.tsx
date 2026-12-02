import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Piezas comunes de la landing. La estructura se dibuja con líneas de 1 px: cada sección
 * vive entre dos "rieles" verticales y se separa de la anterior con una línea horizontal.
 */

export const ctaPrimario =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[4px] bg-lp-gold px-5 text-sm font-semibold text-lp-on-gold transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink";

export const ctaSecundario =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[4px] border border-lp-line-strong px-5 text-sm font-semibold text-lp-fg transition-colors hover:bg-lp-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink";

export function Seccion({
  id,
  tituloId,
  children,
  className,
  interior,
}: {
  id: string;
  tituloId: string;
  children: ReactNode;
  className?: string;
  /** Clases del contenedor con rieles (padding, grid). */
  interior?: string;
}) {
  return (
    <section id={id} aria-labelledby={tituloId} className={cn("scroll-mt-16 border-t border-lp-line", className)}>
      <div className={cn("mx-auto max-w-[76rem] border-lp-line px-5 py-14 sm:px-8 md:py-24 xl:border-x", interior)}>{children}</div>
    </section>
  );
}

/**
 * Encabezado de sección. Hay tres pesos para jerarquizar la página: `destacado` para las
 * secciones protagonistas (la conversación y el bot), normal, y `compacto` para el resto.
 */
export function Encabezado({
  id,
  titulo,
  bajada,
  className,
  destacado,
  compacto,
}: {
  id: string;
  titulo: ReactNode;
  bajada?: ReactNode;
  className?: string;
  destacado?: boolean;
  compacto?: boolean;
}) {
  if (destacado) {
    return (
      <div className={cn("max-w-4xl", className)}>
        <h2 id={id} className="text-balance text-[2.4rem] font-semibold leading-[1] tracking-[-0.045em] sm:text-6xl lg:text-[4.1rem]">
          {titulo}
        </h2>
        {bajada ? <p className="mt-5 max-w-2xl text-pretty text-base leading-7 text-lp-muted sm:text-lg sm:leading-8">{bajada}</p> : null}
      </div>
    );
  }
  return (
    <div className={cn("grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end lg:gap-16", className)}>
      <h2
        id={id}
        className={cn(
          "text-balance font-semibold leading-[1.04] tracking-[-0.04em]",
          compacto ? "text-[1.75rem] sm:text-4xl" : "text-[2.1rem] sm:text-5xl"
        )}
      >
        {titulo}
      </h2>
      {bajada ? <p className="max-w-xl text-pretty text-[15px] leading-6 text-lp-muted sm:text-base sm:leading-7">{bajada}</p> : null}
    </div>
  );
}

/** Leyenda de las maquetas con datos ficticios. */
export function Ilustrativo({ className }: { className?: string }) {
  return <p className={cn("text-xs text-lp-muted", className)}>Ejemplo ilustrativo</p>;
}
