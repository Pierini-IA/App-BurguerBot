import { HeroFlow } from "./hero-flow";
import { ctaPrimario, ctaSecundario } from "./ui";

/**
 * Hero: el texto se renderiza sin animación de entrada (se ve apenas llega el HTML). Lo que se
 * mueve es la maqueta del pedido de punta a punta, que arranca en el cliente.
 */
export function Hero() {
  return (
    <section id="inicio" aria-labelledby="hero-titulo" className="relative isolate overflow-hidden">
      {/* Grilla de fondo: líneas de 1 px que se desvanecen hacia abajo. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 [background-image:linear-gradient(to_right,var(--lp-line)_1px,transparent_1px),linear-gradient(to_bottom,var(--lp-line)_1px,transparent_1px)] [background-size:4rem_4rem] [mask-image:linear-gradient(to_bottom,black,transparent_70%)] opacity-60"
      />
      <div className="mx-auto max-w-[76rem] border-lp-line px-5 pb-16 pt-28 sm:px-8 md:pb-24 md:pt-36 xl:border-x">
        <h1
          id="hero-titulo"
          className="max-w-[17ch] text-balance text-[2.6rem] font-semibold leading-[0.98] tracking-[-0.05em] sm:text-6xl lg:max-w-[20ch] lg:text-[4.4rem]"
        >
          Tus pedidos de WhatsApp, Instagram y Messenger, directo a la cocina.
        </h1>
        <div className="mt-7 flex flex-col gap-7 lg:mt-9 lg:flex-row lg:items-end lg:justify-between">
          <p className="max-w-xl text-pretty text-base leading-7 text-lp-muted sm:text-lg sm:leading-8">
            Un bot que conoce tu menú atiende los chats de tu local, arma el pedido con el total y lo manda a la cocina. Cuando
            hace falta, la conversación la tomás vos.
          </p>
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <a href="#contacto" className={ctaPrimario}>
                Pedir una demo
              </a>
              <a href="#como-funciona" className={ctaSecundario}>
                Ver cómo funciona
              </a>
            </div>
          </div>
        </div>

        <figure className="mt-12 md:mt-16">
          <HeroFlow />
          <figcaption className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs text-lp-muted">
            <span className="hidden sm:inline">Un pedido de punta a punta: el chat, la cocina y el envío.</span>
            <span>Ejemplo ilustrativo</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
