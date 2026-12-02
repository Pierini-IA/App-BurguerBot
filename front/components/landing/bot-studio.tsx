import { FlaskConical } from "lucide-react";
import { CarruselCanales } from "./tarjetas";
import { Encabezado, Ilustrativo, Seccion } from "./ui";

const ajustes = [
  {
    titulo: "Su forma de hablar",
    texto: "Partí de una plantilla (Clásica, Canchera, Premium o Ágil) y ajustá el tono, los emojis, el vos o el usted y el nombre del bot.",
  },
  {
    titulo: "Tus mensajes",
    texto: "El saludo de bienvenida y lo que contesta cuando el local está cerrado.",
  },
  {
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
      className="overflow-hidden rounded-[4px] border border-lp-line bg-lp-panel text-[13px]"
    >
      <div className="flex h-10 items-center border-b border-lp-line px-4">
        <span className="font-semibold">Editor del bot</span>
        <span className="ml-auto text-lp-muted">Borrador</span>
      </div>
      <div className="grid sm:grid-cols-2">
        <div className="border-b border-lp-line p-4 sm:border-b-0 sm:border-r">
          <p className="text-xs text-lp-muted">Plantilla de voz</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {plantillas.map((p) => (
              <li
                key={p}
                className={
                  p === "Canchera"
                    ? "rounded-[3px] border border-lp-gold bg-lp-gold px-2.5 py-1 font-semibold text-lp-on-gold"
                    : "rounded-[3px] border border-lp-line-strong px-2.5 py-1 text-lp-muted"
                }
              >
                {p}
                {p === "Canchera" ? <span className="sr-only"> (elegida)</span> : null}
              </li>
            ))}
          </ul>
          <dl className="mt-4 divide-y divide-lp-line border-y border-lp-line">
            <div className="flex justify-between py-2">
              <dt className="text-lp-muted">Nombre del bot</dt>
              <dd className="font-semibold">Tano</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-lp-muted">Envío a Palermo</dt>
              <dd className="font-semibold">$ 1.500</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-lp-muted">Promo primero</dt>
              <dd className="font-semibold">Grande de muzza</dd>
            </div>
          </dl>
        </div>
        <div className="p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-lp-gold-ink">
            <FlaskConical className="size-3.5" aria-hidden="true" /> Simulador: no crea pedidos reales
          </p>
          <div className="mt-3 space-y-2 leading-[1.35]">
            <p className="max-w-[88%] rounded-[3px] border border-lp-line bg-lp-raise px-3 py-2">¿Qué promo tienen hoy?</p>
            <p className="ml-auto max-w-[88%] rounded-[3px] border border-lp-line-strong px-3 py-2">
              ¡Hoy la grande de muzza está a $ 9.900! ¿Te la mando o pasás a buscarla?
            </p>
          </div>
        </div>
      </div>
      <figcaption className="border-t border-lp-line px-4 py-2 text-right">
        <Ilustrativo />
      </figcaption>
    </figure>
  );
}

/** Editor del bot por local + simulador (ADR-010) y los canales donde atiende. */
export function BotStudio() {
  return (
    <Seccion id="bot" tituloId="bot-titulo">
      <Encabezado
        id="bot-titulo"
        titulo="Habla como tu local. Lo probás antes de publicarlo."
        bajada="Desde el panel elegís cómo atiende y qué sabe de tu negocio. En el simulador le escribís como si fueras un cliente, con tu menú real, y ves qué respondería sin que se cree ningún pedido."
      />
      <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
        <ul className="divide-y divide-lp-line border-y border-lp-line">
          {ajustes.map(({ titulo, texto }) => (
            <li key={titulo} className="py-4">
              <h3 className="text-sm font-semibold">{titulo}</h3>
              <p className="mt-1 text-sm leading-6 text-lp-muted">{texto}</p>
            </li>
          ))}
        </ul>
        <EditorMock />
      </div>

      <div className="mt-12 md:mt-20">
        <h3 className="text-xl font-semibold tracking-[-0.02em]">Un mismo bot, en todos tus canales</h3>
        <div className="mt-6">
          <CarruselCanales />
        </div>
      </div>
    </Seccion>
  );
}
