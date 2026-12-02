import { FlaskConical, MessageSquareText, Store, Wand2 } from "lucide-react";
import { Reveal } from "./motion";

const ajustes = [
  {
    icon: Wand2,
    titulo: "Su forma de hablar",
    texto: "Partí de una plantilla (Clásica, Canchera, Premium o Ágil) y ajustá el tono, los emojis, el vos o el usted y el nombre del bot.",
  },
  {
    icon: MessageSquareText,
    titulo: "Tus mensajes",
    texto: "El saludo de bienvenida y lo que contesta cuando el local está cerrado.",
  },
  {
    icon: Store,
    titulo: "Los datos de tu negocio",
    texto: "Zonas y costo de envío, medios de pago que aceptás y las promos que querés que ofrezca primero.",
  },
];

const plantillas = ["Clásica", "Canchera", "Premium", "Ágil"];

/** Maqueta del editor del bot con el simulador al lado. Datos ficticios. */
function EditorMock() {
  return (
    <figure
      aria-label="Ejemplo ilustrativo: el editor del bot con la plantilla Canchera y el simulador respondiendo una consulta"
      className="rounded-[28px] border border-white/10 bg-[color-mix(in_oklch,var(--frame)_92%,white)] p-5 text-frame-foreground shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)] sm:p-6"
    >
      <p className="text-xs font-semibold text-frame-muted">Plantilla de voz</p>
      <ul className="mt-2 flex flex-wrap gap-2 text-sm">
        {plantillas.map((p) => (
          <li
            key={p}
            className={
              p === "Canchera"
                ? "rounded-full bg-primary px-3 py-1 font-semibold text-primary-foreground"
                : "rounded-full border border-white/15 px-3 py-1 text-frame-foreground/80"
            }
          >
            {p}
            {p === "Canchera" ? <span className="sr-only"> (elegida)</span> : null}
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl bg-white/[0.06] px-3 py-2">
          <dt className="text-xs text-frame-muted">Nombre del bot</dt>
          <dd className="font-semibold">Tano</dd>
        </div>
        <div className="rounded-xl bg-white/[0.06] px-3 py-2">
          <dt className="text-xs text-frame-muted">Envío a Palermo</dt>
          <dd className="font-semibold">$ 1.500</dd>
        </div>
      </dl>

      <div className="mt-5 rounded-2xl border border-dashed border-primary/50 p-4">
        <p className="flex items-center gap-2 text-xs font-semibold text-primary">
          <FlaskConical className="size-4" aria-hidden="true" /> Simulador: no crea pedidos reales
        </p>
        <div className="mt-3 space-y-2.5 text-[13px] leading-5">
          <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-3.5 py-2 text-frame-foreground/90">¿Qué promo tienen hoy?</p>
          <p className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-primary-foreground">
            ¡Hoy la grande de muzza está a $ 9.900! ¿Te la mando o pasás a buscarla? 🍕
          </p>
        </div>
      </div>
      <figcaption className="mt-4 text-right text-[11px] text-frame-muted">Ejemplo ilustrativo</figcaption>
    </figure>
  );
}

/** Editor del bot por local + simulador (ADR-010). */
export function BotStudio() {
  return (
    <section id="bot" aria-labelledby="bot-titulo" className="scroll-mt-20 bg-frame py-20 text-frame-foreground md:py-28">
      <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-14 px-5 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
        <Reveal>
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-primary">Tu bot, a tu manera</p>
          <h2 id="bot-titulo" className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">
            Habla como tu local. Lo probás antes de publicarlo.
          </h2>
          <p className="mt-5 max-w-xl text-frame-foreground/80">
            Desde el panel elegís cómo atiende y qué sabe de tu negocio. En el simulador le escribís como si fueras un cliente,
            con tu menú real, y ves qué respondería sin que se cree ningún pedido.
          </p>
          <ul className="mt-9 space-y-6">
            {ajustes.map(({ icon: Icon, titulo, texto }) => (
              <li key={titulo} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-semibold">{titulo}</span>
                  <span className="mt-1 block text-sm leading-6 text-frame-muted">{texto}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
        <EditorMock />
      </div>
    </section>
  );
}
