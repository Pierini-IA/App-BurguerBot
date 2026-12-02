import { ArrowRight, ChefHat, MessageCircle } from "lucide-react";
import { CountUp, HeroGlow, Stagger, StaggerItem } from "./motion";

/** Maqueta del chat + la comanda en cocina. Datos ficticios, con leyenda. */
function HeroMock() {
  return (
    <figure aria-label="Ejemplo ilustrativo: un pedido por WhatsApp que llega a la cocina" className="relative mx-auto w-full max-w-[30rem]">
      <div className="rounded-[28px] border border-white/10 bg-white/[0.06] p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] backdrop-blur-sm">
        <div className="flex items-center gap-3 border-b border-white/10 pb-4">
          <span className="grid size-10 place-items-center rounded-full bg-white/10">
            <MessageCircle className="size-5 text-primary" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold">Hamburguesería de ejemplo</p>
            <p className="text-xs text-frame-muted">Bot de WhatsApp · en línea</p>
          </div>
        </div>
        <div className="space-y-3 pt-4 text-[13px] leading-5">
          <p className="max-w-[80%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-4 py-2.5 text-frame-foreground/85">
            Hola! Quiero 2 doble cheddar y unas papas grandes, para retirar.
          </p>
          <p className="ml-auto max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-primary-foreground">
            ¡Dale! 2 Doble Cheddar + Papas grandes. Total $ 23.400. ¿Lo confirmo?
          </p>
          <p className="max-w-[80%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-4 py-2.5 text-frame-foreground/85">Sí, confirmalo 🙌</p>
        </div>
      </div>

      <div className="absolute -bottom-10 -left-4 w-56 rounded-2xl border border-black/5 bg-card p-4 text-card-foreground shadow-2xl sm:-left-10">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <ChefHat className="size-4 text-brand-ink" aria-hidden="true" /> En cocina
        </div>
        <p className="mt-2 text-lg font-semibold tracking-tight">Pedido #128</p>
        <ul className="mt-1 text-xs leading-5 text-muted-foreground">
          <li>2 × Doble Cheddar</li>
          <li>1 × Papas grandes</li>
        </ul>
        <p className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">
          Pedidos de hoy: <CountUp value="48" className="font-semibold text-foreground" />
        </p>
      </div>
      <figcaption className="mt-14 text-right text-[11px] text-frame-muted">Ejemplo ilustrativo</figcaption>
    </figure>
  );
}

export function Hero() {
  return (
    <section id="inicio" className="relative isolate overflow-hidden bg-frame text-frame-foreground">
      <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 opacity-50 [background-image:radial-gradient(circle_at_85%_20%,color-mix(in_oklch,var(--primary)_22%,transparent),transparent_38%)]" />
        <HeroGlow />
      </div>
      <div className="mx-auto w-full max-w-7xl px-5 pb-28 pt-36 md:px-8 lg:pb-32 lg:pt-40">
        <Stagger gap={0.1} className="grid gap-x-16 gap-y-16 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <StaggerItem>
              <p className="inline-flex rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[.14em] text-primary">
                Para hamburgueserías
              </p>
            </StaggerItem>
            <StaggerItem>
              <h1 className="mt-6 text-4xl font-bold leading-[1.06] tracking-[-.035em] sm:text-5xl lg:text-[3.4rem]">
                Tus pedidos de WhatsApp, directo a la cocina.
              </h1>
            </StaggerItem>
            <StaggerItem>
              <p className="mt-6 max-w-xl text-base leading-7 text-frame-foreground/75 sm:text-lg">
                Platto atiende el WhatsApp de tu local con un bot que conoce tu menú, arma el pedido y lo manda a la cocina al
                instante. Vos manejás el menú, el stock y las mesas desde un solo panel.
              </p>
            </StaggerItem>
            <StaggerItem>
              <div className="mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <a
                  href="#contacto"
                  className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-primary px-7 font-semibold text-primary-foreground shadow-[0_12px_30px_-10px_color-mix(in_oklch,var(--primary)_80%,transparent)] transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                >
                  Pedir una demo
                </a>
                <a
                  href="#como-funciona"
                  className="inline-flex items-center gap-1.5 rounded text-sm font-semibold text-frame-foreground/85 underline-offset-4 hover:text-frame-foreground hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Ver cómo funciona <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              </div>
              <p className="mt-4 text-sm text-frame-muted">Te mostramos Platto con el menú de tu local. Sin compromiso.</p>
            </StaggerItem>
          </div>
          <StaggerItem>
            <HeroMock />
          </StaggerItem>
        </Stagger>
      </div>
    </section>
  );
}
