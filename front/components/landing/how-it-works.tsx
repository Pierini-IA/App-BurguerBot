"use client";

import { useRef, type ReactNode } from "react";
import { Check, Printer } from "lucide-react";
import { WhatsAppIcon } from "./channel-icons";
import { CON_MOVIMIENTO, ESCRITORIO, gsap, useGSAP } from "./gsap";
import { Encabezado, Ilustrativo } from "./ui";

const pasos = [
  {
    titulo: "El cliente escribe",
    texto: "Por WhatsApp, Instagram o Messenger, donde ya te habla. No tiene que bajar ninguna app.",
  },
  {
    titulo: "El bot arma el pedido",
    texto: "Responde con tu menú y tus precios reales, suma extras, promos y envío, y avisa si algo está agotado.",
  },
  {
    titulo: "Llega a la cocina",
    texto: "Cuando el cliente confirma, la comanda aparece en la pantalla de cocina sin recargar la página.",
  },
  {
    titulo: "Vos seguís todo",
    texto: "El panel se actualiza con cada pedido. Si un cliente necesita a una persona, la conversación la tomás vos.",
  },
] as const;

/* ---------- Mini escenas (UI simplificada, datos ficticios) ---------- */

function Marco({ titulo, extra, children }: { titulo: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[4px] border border-lp-line bg-lp-panel text-[13px]">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-lp-line px-4">
        <span className="font-semibold">{titulo}</span>
        {extra ? <span className="ml-auto text-lp-muted">{extra}</span> : null}
      </div>
      <div className="relative flex-1 p-4">{children}</div>
    </div>
  );
}

function EscenaChat() {
  return (
    <Marco
      titulo={
        <span className="inline-flex items-center gap-2">
          <WhatsAppIcon className="size-5" /> Hamburguesería de ejemplo
        </span>
      }
      extra="WhatsApp"
    >
      <div className="flex flex-col gap-2 leading-[1.35]">
        <p className="ml-auto max-w-[85%] rounded-[3px] border border-lp-gold/60 bg-lp-gold/10 px-3 py-2">¡Hola! Soy Tano. ¿Qué te preparo hoy?</p>
        <div className="grid">
          <span data-a="typing" className="lp-typing inline-flex h-7 items-center gap-1 self-start justify-self-start rounded-[3px] border border-lp-line bg-lp-raise px-2.5 [grid-area:1/1]">
            <span className="size-1.5 rounded-full bg-lp-muted" />
            <span className="size-1.5 rounded-full bg-lp-muted" />
            <span className="size-1.5 rounded-full bg-lp-muted" />
          </span>
          <p data-a="msg" className="max-w-[85%] rounded-[3px] border border-lp-line bg-lp-raise px-3 py-2 [grid-area:1/1]">
            Dos dobles con cheddar y unas papas, para retirar a las 21:30.
          </p>
        </div>
      </div>
    </Marco>
  );
}

const lineas = [
  ["2 × Doble cheddar", "$ 19.600"],
  ["1 × Papas con cheddar", "$ 5.200"],
  ["Retiro en el local", "$ 0"],
] as const;

function EscenaPedido() {
  return (
    <Marco titulo="Pedido en armado" extra="Bot">
      <ul className="divide-y divide-lp-line border-y border-lp-line">
        {lineas.map(([item, precio]) => (
          <li key={item} data-a="linea" className="flex justify-between py-2">
            <span>{item}</span>
            <span className="text-lp-muted">{precio}</span>
          </li>
        ))}
      </ul>
      <p data-a="agotado" className="mt-2 text-xs text-lp-muted">
        Papas rústicas: agotadas por hoy, el bot ofreció las de cheddar.
      </p>
      <p data-a="total" className="mt-3 flex items-baseline justify-between border-t border-lp-line-strong pt-3">
        <span className="font-semibold">Total</span>
        <span className="text-xl font-semibold text-lp-gold-ink">$ 24.800</span>
      </p>
    </Marco>
  );
}

function EscenaCocina() {
  return (
    <Marco
      titulo={
        <span className="inline-flex items-center gap-2">
          <Printer className="size-4 text-lp-muted" aria-hidden="true" /> Cocina
        </span>
      }
      extra="Tiempo real"
    >
      <div className="mx-auto max-w-[15rem]">
        <div className="h-2 rounded-[2px] border border-lp-line-strong bg-lp-raise" />
        <div className="mx-2 overflow-hidden">
          <div data-a="ticket" className="border-x border-b border-dashed border-lp-line-strong bg-lp-bg px-4 pb-4 pt-3">
            <div className="flex items-baseline justify-between">
              <p className="font-condensed text-3xl font-bold leading-none">#131</p>
              <p className="font-condensed text-sm font-semibold uppercase tracking-wide text-lp-muted">Retira 21:30</p>
            </div>
            <ul className="mt-2 font-condensed text-base font-semibold leading-5">
              <li>2 Doble cheddar</li>
              <li>1 Papas con cheddar</li>
            </ul>
            <p className="mt-3 border-t border-dashed border-lp-line pt-2 text-xs text-lp-muted">WhatsApp, confirmado por el cliente</p>
          </div>
        </div>
        <p data-a="sello" className="mt-3 inline-flex items-center gap-1.5 rounded-[2px] border border-lp-gold px-2 py-0.5 font-condensed text-sm font-semibold uppercase tracking-wide">
          <span className="size-1.5 rounded-full bg-lp-gold" /> Nuevo en cocina
        </p>
      </div>
    </Marco>
  );
}

const barras = [38, 52, 44, 61, 57, 70, 66, 84];

function EscenaPanel() {
  return (
    <Marco titulo="Panel del local" extra="Hoy">
      <dl className="grid grid-cols-3 divide-x divide-lp-line border-b border-lp-line pb-3">
        <div className="pr-3">
          <dt className="text-xs text-lp-muted">Pedidos</dt>
          <dd data-a="kpi" className="text-xl font-semibold">
            49
          </dd>
        </div>
        <div className="px-3">
          <dt className="text-xs text-lp-muted">Ventas</dt>
          <dd className="whitespace-nowrap text-xl font-semibold">$ 642.300</dd>
        </div>
        <div className="pl-3">
          <dt className="text-xs text-lp-muted">En cocina</dt>
          <dd className="text-xl font-semibold">3</dd>
        </div>
      </dl>
      <div className="mt-4 flex h-20 items-end gap-1.5" aria-hidden="true">
        {barras.map((h, i) => (
          <span
            key={i}
            data-a="barra"
            className={`flex-1 origin-bottom rounded-t-[1px] ${i === barras.length - 1 ? "bg-lp-gold" : "bg-lp-line-strong"}`}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <p data-a="fila" className="mt-3 flex items-center justify-between border-t border-lp-line pt-2">
        <span>
          <span className="font-semibold">#131</span> <span className="text-lp-muted">2 Doble cheddar, 1 Papas</span>
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-lp-gold-ink">
          <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> Nuevo
        </span>
      </p>
    </Marco>
  );
}

const escenas = [EscenaChat, EscenaPedido, EscenaCocina, EscenaPanel];

/*
 * Entradas con clip-path y transform, sin opacidades intermedias: el texto siempre tiene su
 * contraste final.
 */
const RECORTE = "inset(0% 0% 100% 0%)";
const VISIBLE = "inset(0% 0% 0% 0%)";

/** Timeline de cada mini escena, del estado vacío al final (el HTML trae el final). */
function construirEscena(i: number, raiz: Element) {
  const q = gsap.utils.selector(raiz);
  const tl = gsap.timeline({ defaults: { ease: "power2.out", duration: 0.35 } });
  if (i === 0) {
    tl.from(q("[data-a=typing]"), { autoAlpha: 0, duration: 0.2 })
      .to(q("[data-a=typing]"), { autoAlpha: 0, duration: 0.15 }, "+=0.9")
      .from(q("[data-a=msg]"), { clipPath: RECORTE, y: 8 });
  } else if (i === 1) {
    tl.from(q("[data-a=linea]"), { clipPath: RECORTE, x: -10, stagger: 0.35 })
      .from(q("[data-a=agotado]"), { clipPath: RECORTE }, "+=0.1")
      .from(q("[data-a=total]"), { clipPath: RECORTE, y: 6 }, "+=0.2");
  } else if (i === 2) {
    tl.from(q("[data-a=ticket]"), { yPercent: -100, duration: 1.4, ease: "steps(14)" })
      .from(q("[data-a=sello]"), { clipPath: RECORTE, scale: 0.9 }, "+=0.15");
  } else {
    tl.from(q("[data-a=barra]"), { scaleY: 0, stagger: 0.06, duration: 0.5 })
      .fromTo(q("[data-a=kpi]"), { innerText: 48 }, { innerText: 49, snap: { innerText: 1 }, duration: 0.2 }, "+=0.1")
      .from(q("[data-a=fila]"), { clipPath: RECORTE, y: 8 }, "<");
  }
  return tl;
}

/**
 * Cómo funciona: cuatro pasos. En escritorio (con movimiento) la sección queda fijada y el scroll
 * avanza los pasos; cada uno anima su mini escena. En móvil, o con "reducir movimiento", los
 * pasos se apilan (y en móvil cada escena se anima al entrar en pantalla).
 */
export function HowItWorks() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add({ escritorio: ESCRITORIO, movimiento: CON_MOVIMIENTO }, (ctx) => {
        const { escritorio, movimiento } = ctx.conditions as { escritorio: boolean; movimiento: boolean };
        const el = root.current;
        if (!movimiento || !el) return;
        const q = gsap.utils.selector(el);

        if (!escritorio) {
          q("[data-apilado] [data-escena]").forEach((escena, i) => {
            gsap.timeline({ scrollTrigger: { trigger: escena, start: "top 80%", once: true } }).add(construirEscena(i, escena));
          });
          return;
        }

        el.dataset.pin = "on";
        const items = q("[data-fijo] li");
        const marcar = (activo: number) =>
          items.forEach((li, i) => {
            li.toggleAttribute("data-activo", i === activo);
          });
        marcar(0);

        const escenasFijas = q("[data-fijo] [data-escena]");
        const master = gsap.timeline({
          defaults: { ease: "power2.out" },
          scrollTrigger: {
            trigger: q("[data-fijo]")[0],
            start: "top top",
            // ~110vh por paso: cada uno se lee y su escena termina de animarse antes del siguiente.
            end: () => `+=${window.innerHeight * 4.4}`,
            pin: true,
            scrub: 1.2,
            invalidateOnRefresh: true,
            onUpdate: (self) => marcar(Math.min(3, Math.floor(self.progress * 4))),
          },
        });
        master.fromTo(q("[data-progreso]"), { scaleY: 0 }, { scaleY: 1, ease: "none", duration: 4 }, 0);
        escenasFijas.forEach((escena, i) => {
          if (i > 0)
            master.fromTo(escena, { autoAlpha: 1, clipPath: "inset(100% 0% 0% 0%)", y: 24 }, { clipPath: VISIBLE, y: 0, duration: 0.2 }, i);
          master.add(construirEscena(i, escena).totalDuration(0.6), i + 0.12);
          if (i < 3) master.to(escena, { clipPath: RECORTE, y: -24, duration: 0.15 }, i + 0.85);
        });

        return () => {
          delete el.dataset.pin;
          items.forEach((li) => li.removeAttribute("data-activo"));
        };
      });
    },
    { scope: root }
  );

  return (
    <section ref={root} id="como-funciona" aria-labelledby="como-funciona-titulo" className="group/hw scroll-mt-16 border-t border-lp-line">
      {/* Versión fijada (escritorio con movimiento). Oculta hasta que la activa el JS. */}
      <div data-fijo className="hidden group-data-[pin=on]/hw:block">
        <div className="mx-auto flex h-svh max-w-[76rem] flex-col justify-center border-lp-line px-8 pt-16 xl:border-x">
          <Encabezado
            id="como-funciona-titulo"
            destacado
            titulo="Tus clientes piden por chat, el bot arma el pedido."
            bajada="Del chat a la cocina, sin pasar por el papel. El bot no inventa: solo ofrece lo que cargaste en el menú y respeta el stock."
          />
          <div className="mt-8 grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-16">
            <ol className="relative border-l border-lp-line">
              <span data-progreso aria-hidden="true" className="absolute -left-px top-0 h-full w-px origin-top bg-lp-gold" />
              {pasos.map((p, i) => (
                <li key={p.titulo} className="group/paso py-3 pl-6">
                  <h3 className="flex items-baseline gap-3 text-lg font-semibold text-lp-muted transition-colors duration-300 group-data-activo/paso:text-lp-fg">
                    <span className="font-condensed text-base text-lp-muted group-data-activo/paso:text-lp-gold-ink">
                      {i + 1}
                    </span>
                    {p.titulo}
                  </h3>
                  <p className="mt-1 max-w-sm pl-6 text-sm leading-6 text-lp-muted">{p.texto}</p>
                </li>
              ))}
            </ol>
            <div aria-hidden="true" className="relative h-[19rem]">
              {escenas.map((Escena, i) => (
                <div key={i} data-escena className="absolute inset-0" style={i === 0 ? undefined : { opacity: 0, visibility: "hidden" }}>
                  <Escena />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Versión apilada: móvil, sin JS o con "reducir movimiento". */}
      <div data-apilado className="group-data-[pin=on]/hw:hidden">
        <div className="mx-auto max-w-[76rem] border-lp-line px-5 py-14 sm:px-8 md:py-24 xl:border-x">
          <Encabezado
            id="como-funciona-titulo-apilado"
            destacado
            titulo="Tus clientes piden por chat, el bot arma el pedido."
            bajada="Del chat a la cocina, sin pasar por el papel. El bot no inventa: solo ofrece lo que cargaste en el menú y respeta el stock."
          />
          <ol className="mt-8 grid gap-x-8 gap-y-8 md:mt-14 md:gap-y-12 lg:grid-cols-2">
            {pasos.map((p, i) => {
              const Escena = escenas[i];
              return (
                <li key={p.titulo} className="border-t border-lp-line pt-4">
                  <h3 className="flex items-baseline gap-3 text-lg font-semibold">
                    <span className="font-condensed text-base text-lp-gold-ink">{i + 1}</span>
                    {p.titulo}
                  </h3>
                  <p className="mt-1 pl-6 text-sm leading-6 text-lp-muted">{p.texto}</p>
                  <div data-escena aria-hidden="true" className="mt-3 lg:mt-5 lg:h-[17.5rem]">
                    <Escena />
                  </div>
                </li>
              );
            })}
          </ol>
          <Ilustrativo className="mt-6 text-right" />
        </div>
      </div>
    </section>
  );
}
