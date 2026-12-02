import { BarChart3, CalendarRange, GitCompareArrows, Lock, Trophy } from "lucide-react";

const INCLUYE = [
  { icon: BarChart3, texto: "Ventas por día, semana y mes" },
  { icon: Trophy, texto: "Ranking de productos más vendidos" },
  { icon: GitCompareArrows, texto: "Comparación con el período anterior" },
  { icon: CalendarRange, texto: "Cualquier rango de fechas de hasta un año" },
];

/**
 * Estado de «función del plan Premium» (el backend respondió 402). No es un error: explica qué
 * incluye y cómo habilitarlo.
 */
export function PlanPremium({ planActual }: { planActual?: string | null }) {
  return (
    <section
      aria-labelledby="reportes-premium-title"
      className="relative overflow-hidden rounded-2xl border border-border bg-frame px-6 py-10 text-frame-foreground sm:px-10 sm:py-14"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-2xl flex-col items-center text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Lock className="size-5" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <p className="mt-5 text-[11px] font-semibold uppercase tracking-[.16em] text-primary">Plan Premium</p>
        <h2 id="reportes-premium-title" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          Los reportes avanzados están disponibles en el plan Premium
        </h2>
        <p className="mt-3 max-w-xl text-sm leading-6 text-frame-muted">
          {planActual ? (
            <>
              Tu local está en el plan <strong className="font-semibold text-frame-foreground">{planActual}</strong>.{" "}
            </>
          ) : null}
          Con Premium ves cuánto vendés, qué productos salen más y cómo te fue contra el período anterior. Para
          habilitarlo, pedile el cambio de plan al administrador de Platto.
        </p>
        <ul className="mt-8 grid w-full gap-3 text-left sm:grid-cols-2">
          {INCLUYE.map(({ icon: Icon, texto }) => (
            <li key={texto} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
              <Icon className="size-4 shrink-0 text-primary" strokeWidth={1.8} aria-hidden="true" />
              {texto}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
