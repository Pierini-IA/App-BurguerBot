"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { Bike, Check } from "lucide-react";
import { InstagramIcon, MessengerIcon, WhatsAppIcon } from "./channel-icons";
import { CON_MOVIMIENTO, gsap, pausarFueraDePantalla, useGSAP } from "./gsap";

/**
 * Pedido de punta a punta, en loop: un cliente escribe por un canal, el bot responde con el
 * total, la comanda entra a la cocina, pasa a "en preparación" y a "listo", y sale el delivery.
 * Alterna canal y rubro en cada vuelta.
 *
 * Sin JavaScript (o con "reducir movimiento") se ve quieta la primera escena completa: el HTML
 * ya trae ese estado, y el timeline arranca justo desde ahí.
 */
const escenas = [
  {
    Icon: WhatsAppIcon,
    canal: "WhatsApp",
    local: "Pizzería de ejemplo",
    cliente: "Hola! Una grande de muzza y 2 fainá, con envío a Palermo.",
    bot: "Grande de muzzarella + 2 fainá + envío.",
    total: "$ 19.700",
    confirma: "Sí, confirmalo",
    numero: "128",
    items: ["1 Grande muzzarella", "2 Fainá"],
    barrio: "Palermo",
    eta: "25 min",
    envio: "$ 1.500",
  },
  {
    Icon: InstagramIcon,
    canal: "Instagram",
    local: "Café de ejemplo",
    cliente: "¿Me mandás 2 cortados y 4 medialunas a Villa Crespo?",
    bot: "2 cortados + 4 medialunas + envío.",
    total: "$ 11.400",
    confirma: "Dale, gracias",
    numero: "129",
    items: ["2 Cortado", "4 Medialuna"],
    barrio: "Villa Crespo",
    eta: "15 min",
    envio: "$ 1.200",
  },
  {
    Icon: MessengerIcon,
    canal: "Messenger",
    local: "Restaurante de ejemplo",
    cliente: "Una milanesa napolitana con puré para Caballito.",
    bot: "Milanesa napolitana con puré + envío.",
    total: "$ 16.400",
    confirma: "Perfecto, confirmo",
    numero: "130",
    items: ["1 Milanesa napolitana", "1 Puré"],
    barrio: "Caballito",
    eta: "30 min",
    envio: "$ 1.800",
  },
] as const;

const columnas = ["Nuevo", "En preparación", "Listo"] as const;

/** Estado inicial de cada capa: la escena 0 completa; las demás, ocultas. */
const oculta = { opacity: 0, visibility: "hidden" } as const;

/*
 * Las entradas y salidas se hacen con clip-path y transform, nunca con opacidades intermedias:
 * el texto siempre tiene su contraste final (también para el control de axe).
 */
const VISIBLE = "inset(0% 0% 0% 0%)";
const OCULTO = "inset(0% 0% 100% 0%)";

export function HeroFlow() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(CON_MOVIMIENTO, () => {
        const q = gsap.utils.selector(root);
        const tl = gsap.timeline({
          repeat: -1,
          paused: true,
          defaults: { ease: "power2.out" },
        });
        const colOn = [0, 1, 2].map((n) => q(`[data-col-on="${n}"]`)[0]);
        const colBar = [0, 1, 2].map((n) => q(`[data-col-bar="${n}"]`)[0]);

        escenas.forEach((_, i) => {
          const capas = q(`[data-escena="${i}"]`);
          const el = (nombre: string) =>
            q(`[data-escena="${i}"] [data-p="${nombre}"]`);
          const burbujas = [el("cliente"), el("bot"), el("confirma")];
          const ticket = el("ticket");
          const envio = el("envio");
          const typing = [el("typing-cliente"), el("typing-bot")];
          // Instantáneo: cambia lo que se ve sin pasar por opacidades intermedias.
          const ver = (t: gsap.TweenTarget, pos?: gsap.Position) =>
            tl.set(t, { autoAlpha: 1 }, pos);
          const ocultar = (t: gsap.TweenTarget, pos?: gsap.Position) =>
            tl.set(t, { autoAlpha: 0 }, pos);

          // Reinicio de la escena.
          tl.set(capas, { autoAlpha: 1, clipPath: VISIBLE }, `e${i}`)
            .set([...burbujas, ticket], { clipPath: OCULTO, y: 8 }, `e${i}`)
            .set(typing, { autoAlpha: 0 }, `e${i}`)
            .set(ticket, { xPercent: 0, x: 0 }, `e${i}`)
            .set(
              [
                el("chip-1"),
                el("chip-2"),
                el("en-camino"),
                el("entregado"),
                el("flash"),
              ],
              { autoAlpha: 0 },
              `e${i}`,
            )
            .set([el("chip-0"), el("esperando")], { autoAlpha: 1 }, `e${i}`)
            .set(envio, { xPercent: -100, x: 0, autoAlpha: 1 }, `e${i}`)
            .set([...colOn, ...colBar], { autoAlpha: 0 }, `e${i}`);

          // Chat: escribe el cliente, responde el bot con el total, confirma.
          ver(typing[0], `e${i}+=0.3`);
          ocultar(typing[0], "+=0.9");
          tl.to(burbujas[0], { clipPath: VISIBLE, y: 0, duration: 0.35 });
          ver(typing[1], "+=0.35");
          ocultar(typing[1], "+=1");
          tl.to(burbujas[1], { clipPath: VISIBLE, y: 0, duration: 0.35 }).to(
            burbujas[2],
            { clipPath: VISIBLE, y: 0, duration: 0.35 },
            "+=0.9",
          );

          // Cocina: entra la comanda y recorre las tres columnas con tiempo para leer cada estado.
          // En cada cambio la comanda destella y se resalta la columna activa.
          const destello = () =>
            tl.fromTo(
              el("flash"),
              { autoAlpha: 1 },
              {
                autoAlpha: 0,
                duration: 0.9,
                ease: "power1.out",
                immediateRender: false,
              },
              "<",
            );
          const columna = (n: number) => {
            ocultar([...colOn, ...colBar], "<");
            ver([colOn[n], colBar[n]], "<");
          };
          tl.to(ticket, { clipPath: VISIBLE, y: 0, duration: 0.4 }, "+=0.35");
          destello();
          columna(0);
          tl.to(
            ticket,
            { xPercent: 100, duration: 0.7, ease: "power3.inOut" },
            "+=2.2",
          );
          ocultar(el("chip-0"), "<");
          ver(el("chip-1"), "<0.45");
          columna(1);
          destello();
          tl.to(
            ticket,
            { xPercent: 200, duration: 0.7, ease: "power3.inOut" },
            "+=2.6",
          );
          ocultar(el("chip-1"), "<");
          ver(el("chip-2"), "<0.45");
          columna(2);
          destello();

          // Envío: sale el delivery cuando la comanda ya lleva un rato en "Listo", y llega.
          ocultar(el("esperando"), "+=1.4");
          ver(el("en-camino"), "<");
          tl.addLabel(`camino${i}`).to(envio, {
            xPercent: 0,
            duration: 2.4,
            ease: "power1.inOut",
          });
          ocultar(el("en-camino"));
          ver(el("entregado"), "<");
          // Salida: las capas se "enrollan" hacia arriba (sin fundido).
          tl.to(
            capas,
            { clipPath: OCULTO, duration: 0.45, ease: "power2.in" },
            "+=1.6",
          );
          ocultar(capas);
        });

        // El HTML muestra la escena 0 con la comanda lista y el delivery a mitad de camino:
        // el loop arranca desde ese mismo punto, sin salto visual.
        tl.seek(tl.labels.camino0 + 1.2);
        const st = pausarFueraDePantalla(root.current!, tl);
        return () => st.kill();
      });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="relative">
      <div
        aria-hidden="true"
        className="grid h-[32rem] grid-rows-[minmax(0,1fr)_12rem_5.5rem] overflow-hidden rounded-md border border-lp-line bg-lp-panel text-lp-fg shadow-[0_40px_120px_-60px_rgba(0,0,0,0.55)] sm:h-[30rem] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:grid-rows-[minmax(0,1fr)_5.5rem] lg:h-[22rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,0.7fr)] lg:grid-rows-1"
      >
        {/* Chat */}
        <div className="relative border-b border-lp-line sm:row-span-1 sm:border-r lg:border-b-0">
          {escenas.map((e, i) => (
            <div
              key={e.numero}
              data-escena={i}
              className="absolute inset-0 flex flex-col"
              style={i === 0 ? undefined : oculta}
            >
              <div className="flex h-11 items-center gap-2.5 border-b border-lp-line px-4 text-[13px]">
                <e.Icon className="size-5" />
                <span className="font-semibold">{e.local}</span>
                <span className="ml-auto text-lp-muted">{e.canal}</span>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4 text-[13px] leading-[1.35]">
                {/* El "escribiendo" ocupa la misma celda que el mensaje que viene. */}
                <div className="grid">
                  <Typing
                    data-p="typing-cliente"
                    className="[grid-area:1/1] self-start justify-self-start"
                    style={oculta}
                  />
                  <p
                    data-p="cliente"
                    className="[grid-area:1/1] max-w-[88%] rounded-[3px] border border-lp-line bg-lp-raise px-3 py-2"
                  >
                    {e.cliente}
                  </p>
                </div>
                <div className="grid">
                  <Typing
                    data-p="typing-bot"
                    className="[grid-area:1/1] self-start justify-self-end"
                    style={oculta}
                  />
                  <p
                    data-p="bot"
                    className="[grid-area:1/1] ml-auto max-w-[88%] rounded-[3px] border border-lp-gold/60 bg-lp-gold/10 px-3 py-2"
                  >
                    {e.bot} Total{" "}
                    <strong className="whitespace-nowrap font-semibold text-lp-gold-ink">
                      {e.total}
                    </strong>
                    . ¿Lo confirmo?
                  </p>
                </div>
                <p
                  data-p="confirma"
                  className="max-w-[88%] rounded-[3px] border border-lp-line bg-lp-raise px-3 py-2"
                >
                  {e.confirma}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Cocina */}
        <div className="relative flex flex-col border-b border-lp-line sm:border-b-0 lg:border-r">
          <div className="flex h-11 items-center border-b border-lp-line px-4 text-[13px]">
            <span className="font-semibold">Cocina</span>
            <span className="ml-auto text-lp-muted">Tiempo real</span>
          </div>
          <div className="relative grid flex-1 grid-cols-3">
            {columnas.map((c, i) => (
              <div
                key={c}
                className={cn(
                  "relative",
                  i < 2 && "border-r border-dashed border-lp-line",
                )}
              >
                {/* Columna activa: barra dorada arriba y título resaltado (los maneja la timeline). */}
                <span
                  data-col-bar={i}
                  className="absolute inset-x-0 top-0 h-0.5 bg-lp-gold"
                  style={oculta}
                />
                <p className="relative px-2.5 pt-2 font-condensed text-[13px] font-semibold uppercase tracking-wide">
                  <span className="text-lp-muted">{c}</span>
                  <span
                    data-col-on={i}
                    className="absolute left-2.5 top-2 bg-lp-panel text-lp-gold-ink"
                    style={oculta}
                  >
                    {c}
                  </span>
                </p>
                {/* Comandas anteriores, quietas, para que la cocina no se vea vacía. */}
                {i > 0 ? (
                  <div className="mx-2 mt-[8.25rem] hidden rounded-[3px] border border-dashed border-lp-line-strong p-2.5 text-lp-muted lg:block">
                    <p className="font-condensed text-lg font-bold leading-none">
                      #{i === 1 ? "127" : "126"}
                    </p>
                    <p className="mt-1 font-condensed text-[13px] font-medium leading-4">
                      {i === 1 ? "2 Empanada de carne" : "1 Napolitana"}
                    </p>
                  </div>
                ) : null}
              </div>
            ))}
            {escenas.map((e, i) => (
              <div
                key={e.numero}
                data-escena={i}
                // La capa ocupa toda la cocina: el clip-path de la escena recorta a esta caja, y si fuera
                // de un tercio la comanda desaparecería al pasar a "En preparación" y a "Listo".
                className="pointer-events-none absolute inset-0 pt-7"
                style={i === 0 ? undefined : oculta}
              >
                {/* Lo que se desplaza es una columna exacta (w-1/3 con padding), así xPercent 100 = una columna. */}
                <div
                  data-p="ticket"
                  className="w-1/3 px-2"
                  style={
                    i === 0 ? { transform: "translateX(200%)" } : undefined
                  }
                >
                  <div className="relative rounded-[3px] border border-lp-line-strong bg-lp-bg p-2.5">
                    <span
                      data-p="flash"
                      className="absolute -inset-px rounded-[3px] border border-lp-gold"
                      style={oculta}
                    />
                    <p className="font-condensed text-xl font-bold leading-none">
                      #{e.numero}
                    </p>
                    <ul className="mt-1.5 font-condensed text-[13px] font-medium leading-4 text-lp-fg/85">
                      {e.items.map((it) => (
                        <li key={it} className="truncate">
                          {it}
                        </li>
                      ))}
                    </ul>
                    <div className="relative mt-2 h-5 font-condensed text-xs font-semibold uppercase tracking-wide">
                      <span
                        data-p="chip-0"
                        className="absolute inset-y-0 left-0 inline-flex items-center rounded-[2px] border border-lp-line-strong px-1.5"
                        style={oculta}
                      >
                        Nuevo
                      </span>
                      <span
                        data-p="chip-1"
                        className="absolute inset-y-0 left-0 inline-flex items-center rounded-[2px] border border-lp-line-strong px-1.5"
                        style={oculta}
                      >
                        Preparando
                      </span>
                      <span
                        data-p="chip-2"
                        className="absolute inset-y-0 left-0 inline-flex items-center gap-1 rounded-[2px] bg-lp-gold px-1.5 text-lp-on-gold"
                        style={i === 0 ? undefined : oculta}
                      >
                        <Check className="size-3" strokeWidth={3} /> Listo
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Envío */}
        <div className="relative sm:col-span-2 sm:border-t sm:border-lp-line lg:col-span-1 lg:border-t-0">
          <div className="hidden h-11 items-center border-b border-lp-line px-4 text-[13px] lg:flex">
            <span className="font-semibold">Envío</span>
          </div>
          {escenas.map((e, i) => (
            <div
              key={e.numero}
              data-escena={i}
              className="absolute inset-0 flex flex-col justify-center gap-3 px-4 lg:top-11 lg:justify-start lg:pt-5"
              style={i === 0 ? undefined : oculta}
            >
              <div className="relative h-5 text-[13px] font-semibold">
                <span
                  data-p="esperando"
                  className="absolute inset-0"
                  style={oculta}
                >
                  Esperando la comanda
                </span>
                <span
                  data-p="en-camino"
                  className="absolute inset-0 inline-flex items-center gap-1.5"
                  style={i === 0 ? undefined : oculta}
                >
                  <Bike className="size-4 text-lp-gold-ink" /> En camino
                </span>
                <span
                  data-p="entregado"
                  className="absolute inset-0 inline-flex items-center gap-1.5"
                  style={oculta}
                >
                  <Check className="size-4 text-lp-gold-ink" strokeWidth={3} />{" "}
                  Entregado
                </span>
              </div>
              <div className="relative h-px overflow-hidden bg-lp-line">
                <div
                  data-p="envio"
                  className="absolute inset-0 bg-lp-gold"
                  style={i === 0 ? { transform: "translateX(-45%)" } : oculta}
                />
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs lg:grid-cols-1 lg:gap-2.5">
                <div>
                  <dt className="text-lp-muted">Destino</dt>
                  <dd className="font-medium">{e.barrio}</dd>
                </div>
                <div>
                  <dt className="text-lp-muted">Llega en</dt>
                  <dd className="font-medium">{e.eta}</dd>
                </div>
                <div>
                  <dt className="text-lp-muted">Envío</dt>
                  <dd className="font-medium">{e.envio}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Typing({
  className,
  style,
  ...rest
}: {
  className?: string;
  style?: React.CSSProperties;
  "data-p": string;
}) {
  return (
    <span
      {...rest}
      style={style}
      className={`lp-typing inline-flex h-7 items-center gap-1 rounded-[3px] border border-lp-line bg-lp-raise px-2.5 ${className ?? ""}`}
    >
      <span className="size-1.5 rounded-full bg-lp-muted" />
      <span className="size-1.5 rounded-full bg-lp-muted" />
      <span className="size-1.5 rounded-full bg-lp-muted" />
    </span>
  );
}
