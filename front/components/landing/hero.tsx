import { ArrowRight, ChefHat } from "lucide-react";
import { CountUp, HeroGlow, Settle } from "./motion";
import { InstagramIcon, MessengerIcon, WhatsAppIcon } from "./channel-icons";

/**
 * Chats que entran por canales distintos, de locales de rubros distintos. Las dos tarjetas de
 * atrás muestran solo el último mensaje; la de adelante, la conversación completa.
 */
function ChatPeek({
  Icon,
  canal,
  local,
  mensaje,
  className,
}: {
  Icon: typeof WhatsAppIcon;
  canal: string;
  local: string;
  mensaje: string;
  className?: string;
}) {
  return (
    <div className={`rounded-[22px] border border-white/10 bg-[color-mix(in_oklch,var(--frame)_86%,white)] px-4 py-3 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.8)] ${className ?? ""}`}>
      <p className="flex items-center gap-2 text-xs text-frame-muted">
        <Icon className="size-4 text-primary" />
        <span className="font-semibold text-frame-foreground">{canal}</span>
        <span aria-hidden="true">·</span>
        <span>{local}</span>
      </p>
      <p className="mt-1.5 text-[13px] leading-5 text-frame-foreground/85">{mensaje}</p>
    </div>
  );
}

/** Maqueta del hero: tres canales, una comanda. Datos ficticios, con leyenda. */
function HeroMock() {
  return (
    <figure
      aria-label="Ejemplo ilustrativo: mensajes de WhatsApp, Instagram y Messenger que el bot convierte en un pedido para la cocina"
      className="relative mx-auto w-full max-w-[30rem]"
    >
      <div className="relative">
        <ChatPeek
          Icon={InstagramIcon}
          canal="Instagram"
          local="Café de ejemplo"
          mensaje="¿Me guardás 6 medialunas para retirar a las 10?"
          className="relative z-0 mx-6 sm:mx-10"
        />
        <ChatPeek
          Icon={MessengerIcon}
          canal="Messenger"
          local="Rotisería de ejemplo"
          mensaje="Un pollo al spiedo con papas para las 21, ¿llego?"
          className="relative z-10 mx-3 -mt-1.5 sm:mx-5"
        />

        <div className="relative z-20 -mt-1.5 rounded-[28px] border border-white/10 bg-[color-mix(in_oklch,var(--frame)_92%,white)] p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)]">
          <div className="flex items-center gap-3 border-b border-white/10 pb-4">
            <span className="grid size-10 place-items-center rounded-full bg-primary/15">
              <WhatsAppIcon className="size-5 text-primary" />
            </span>
            <div>
              <p className="text-sm font-semibold">Pizzería de ejemplo</p>
              <p className="text-xs text-frame-muted">WhatsApp · responde el bot</p>
            </div>
          </div>
          <div className="space-y-3 pt-4 text-[13px] leading-5">
            <p className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-4 py-2.5 text-frame-foreground/90">
              Hola! Una grande de muzza y 2 fainá, con envío a Palermo.
            </p>
            <p className="ml-auto max-w-[82%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-primary-foreground">
              ¡Dale! Grande de muzzarella + 2 fainá + envío. Total $ 19.700. ¿Lo confirmo?
            </p>
            <p className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-4 py-2.5 text-frame-foreground/90">Sí, confirmalo 🙌</p>
          </div>
        </div>
      </div>

      <Settle className="relative z-30 -mt-6 ml-2 w-60 sm:-ml-10">
        <div className="rounded-xl border border-black/5 bg-card p-4 text-card-foreground shadow-2xl">
          <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <ChefHat className="size-4 text-brand-ink" aria-hidden="true" /> En cocina
          </p>
          <p className="mt-1 font-condensed text-3xl font-bold uppercase leading-none tracking-wide">Pedido #128</p>
          <ul className="mt-2 font-condensed text-base font-semibold leading-5">
            <li>1 × Grande de muzzarella</li>
            <li>2 × Fainá</li>
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">Delivery · envío incluido</p>
          <p className="mt-3 border-t border-dashed border-border pt-2 text-xs text-muted-foreground">
            Pedidos de hoy: <CountUp value="48" className="font-semibold text-foreground" />
          </p>
        </div>
      </Settle>
      <figcaption className="mt-3 text-right text-[11px] text-frame-muted">Ejemplo ilustrativo</figcaption>
    </figure>
  );
}

/**
 * El texto del hero se renderiza sin animación de entrada: se ve apenas llega el HTML.
 * Solo se mueven el brillo de fondo y la comanda.
 */
export function Hero() {
  return (
    <section id="inicio" aria-labelledby="hero-titulo" className="relative isolate overflow-hidden bg-frame text-frame-foreground">
      <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 opacity-50 [background-image:radial-gradient(circle_at_85%_20%,color-mix(in_oklch,var(--primary)_22%,transparent),transparent_38%)]" />
        <HeroGlow />
      </div>
      <div className="mx-auto w-full max-w-7xl px-5 pb-28 pt-32 md:px-8 lg:pb-32 lg:pt-40">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <p className="inline-flex rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-primary">
              Para pizzerías, cafés, hamburgueserías, rotiserías y restaurantes
            </p>
            <h1 id="hero-titulo" className="mt-6 text-4xl font-bold leading-[1.06] tracking-[-.035em] sm:text-5xl lg:text-[3.4rem]">
              Tus pedidos de WhatsApp, Instagram y Messenger, directo a la cocina.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-frame-foreground/80 sm:text-lg">
              Platto atiende los chats de tu local con un bot que conoce tu menú, arma el pedido y lo manda a la cocina al
              instante. Cuando hace falta, tomás la conversación vos. Menú, stock, mesas y reservas, en un solo panel.
            </p>
            <div className="mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <a
                href="#contacto"
                className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-primary px-7 font-semibold text-primary-foreground shadow-[0_12px_30px_-10px_color-mix(in_oklch,var(--primary)_80%,transparent)] transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
              >
                Pedir una demo
              </a>
              <a
                href="#como-funciona"
                className="inline-flex items-center gap-1.5 rounded text-sm font-semibold text-frame-foreground/85 underline-offset-4 hover:text-frame-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
              >
                Ver cómo funciona <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>
            <p className="mt-4 text-sm text-frame-muted">Te mostramos Platto con el menú de tu local. Sin compromiso.</p>
          </div>
          <HeroMock />
        </div>
      </div>
    </section>
  );
}
