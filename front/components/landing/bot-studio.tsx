import { BotDemo } from "./bot-demo";
import { CarruselCanales } from "./tarjetas";
import { Encabezado, Seccion } from "./ui";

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

/**
 * Editor del bot por local + simulador (ADR-010), como demo interactiva, y los canales donde
 * atiende. Es una de las dos secciones protagonistas de la landing.
 */
export function BotStudio() {
  return (
    <Seccion id="bot" tituloId="bot-titulo">
      <Encabezado
        id="bot-titulo"
        destacado
        titulo="Configurá cómo habla tu bot y probalo antes de publicarlo."
        bajada="Elegí una plantilla y mirá cómo cambia la respuesta. En el simulador le escribís como si fueras un cliente, con tu menú real, sin que se cree ningún pedido."
      />
      <div className="mt-10 md:mt-14">
        <BotDemo />
      </div>
      <ul className="mt-8 hidden gap-px overflow-hidden rounded-[4px] border border-lp-line bg-lp-line md:grid md:grid-cols-3">
        {ajustes.map(({ titulo, texto }) => (
          <li key={titulo} className="bg-lp-bg p-4">
            <h3 className="text-sm font-semibold">{titulo}</h3>
            <p className="mt-1 text-sm leading-6 text-lp-muted">{texto}</p>
          </li>
        ))}
      </ul>

      <div className="mt-14 md:mt-20">
        <h3 className="text-2xl font-semibold tracking-[-0.03em]">Un mismo bot en WhatsApp, Instagram y Messenger</h3>
        <p className="mt-2 max-w-xl text-sm leading-6 text-lp-muted">Y también responde los comentarios de tus publicaciones.</p>
        <div className="mt-6">
          <CarruselCanales />
        </div>
      </div>
    </Seccion>
  );
}
