import { Lock, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const INCLUYE = [
  "Toma pedidos y reservas por WhatsApp, Instagram y Messenger",
  "Responde con la voz de tu local",
  "Probalo en el simulador antes de activarlo",
];

/**
 * Estado «el plan no incluye el bot de WhatsApp» (feature `BOT_WHATSAPP` ausente o 402 del
 * backend). No es un error: explica qué incluye el bot y cómo habilitarlo. Lo usan la página
 * del bot (bloqueada sin la feature, ADR-015) y el simulador (402).
 */
export function PlanSinBot({
  planActual,
  titulo = "El simulador viene con el bot de WhatsApp",
  testId = "simulador-upsell",
  puedeEditar = true,
  className,
}: {
  planActual?: string | null;
  titulo?: string;
  testId?: string;
  /** El editor sigue visible (402 en el simulador): se aclara que se puede dejar listo. */
  puedeEditar?: boolean;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "relative overflow-hidden rounded-2xl bg-frame px-5 py-8 text-center text-frame-foreground",
        className
      )}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-md flex-col items-center">
        <span className="grid size-11 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Lock className="size-5" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <h3 className="mt-4 text-lg font-semibold tracking-tight">{titulo}</h3>
        <p className="mt-2 text-sm leading-6 text-frame-muted">
          {planActual ? (
            <>
              Tu local está en el plan <strong className="font-semibold text-frame-foreground">{planActual}</strong>, que no
              incluye el bot (o el plan está vencido).{" "}
            </>
          ) : (
            <>Tu plan no incluye el bot (o está vencido). </>
          )}
          {puedeEditar ? "Igual podés dejar la personalización lista: se usa apenas lo habilites. " : null}
          Para habilitarlo, pedile el cambio de plan al administrador de Platto.
        </p>
        <ul className="mt-5 grid w-full gap-2 text-left text-sm">
          {INCLUYE.map((t) => (
            <li key={t} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
              <Sparkles className="size-4 shrink-0 text-primary" strokeWidth={1.8} aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
