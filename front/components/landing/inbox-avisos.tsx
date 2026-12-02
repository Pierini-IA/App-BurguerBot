import { AlertTriangle, BellRing, CalendarDays, Hand, PackageMinus, RotateCcw, Sun } from "lucide-react";
import { InstagramIcon, MessengerIcon, WhatsAppIcon } from "./channel-icons";
import { Encabezado, Ilustrativo, Seccion } from "./ui";

const conversaciones = [
  {
    Icon: WhatsAppIcon,
    canal: "WhatsApp",
    cliente: "Martina",
    mensaje: "El pedido llegó frío, ¿me ayudan?",
    estado: "Derivada a una persona",
    resaltada: true,
  },
  {
    Icon: InstagramIcon,
    canal: "Instagram",
    cliente: "@juli.cafe",
    mensaje: "¿Hacen tortas por encargo?",
    estado: "Tomada por Lucía",
    resaltada: false,
  },
  {
    Icon: MessengerIcon,
    canal: "Messenger",
    cliente: "Diego",
    mensaje: "Listo, confirmado. ¡Gracias!",
    estado: "Atiende el bot",
    resaltada: false,
  },
];

const puntos = [
  { icon: Hand, texto: "Tomás cualquier conversación con un toque y respondés vos, desde el mismo panel." },
  { icon: AlertTriangle, texto: "Si un cliente reclama o pide hablar con alguien, el bot le avisa y te la pasa." },
  { icon: RotateCcw, texto: "La devolvés al bot cuando terminás. Si nadie responde en 2 horas, vuelve sola." },
];

const avisos = [
  { icon: PackageMinus, color: "#EF4444", titulo: "Stock bajo", texto: "Cuando un ingrediente llega a su mínimo." },
  { icon: BellRing, color: "#F97316", titulo: "Errores del bot", texto: "Si el bot no pudo responder, te enterás enseguida." },
  { icon: Sun, color: "#EAB308", titulo: "Resumen diario", texto: "Pedidos, ingresos y lo más vendido de ayer." },
  { icon: CalendarDays, color: "#A855F7", titulo: "Resumen semanal", texto: "La semana completa, en el plan Premium." },
];

/** Maqueta del inbox: conversaciones de los tres canales con su estado. Datos ficticios. */
function InboxMock() {
  return (
    <figure
      aria-label="Ejemplo ilustrativo: el inbox con conversaciones de WhatsApp, Instagram y Messenger"
      className="overflow-hidden rounded-[4px] border border-lp-line bg-lp-panel"
    >
      <div className="flex h-10 items-center border-b border-lp-line px-4 text-[13px]">
        <span className="font-semibold">Inbox</span>
        <span className="ml-auto text-lp-muted">3 conversaciones</span>
      </div>
      <ul className="divide-y divide-lp-line">
        {conversaciones.map(({ Icon, canal, cliente, mensaje, estado, resaltada }) => (
          <li key={cliente} className="relative flex items-start gap-3 px-4 py-3.5">
            {resaltada ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-lp-gold" /> : null}
            <span className="shrink-0 pt-0.5">
              <Icon className="size-7" />
              <span className="sr-only">{canal}</span>
            </span>
            <span className="min-w-0 flex-1 text-sm">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{cliente}</span>
                <span className={`text-xs font-semibold ${resaltada ? "text-lp-gold-ink" : "text-lp-muted"}`}>{estado}</span>
              </span>
              <span className="mt-0.5 block truncate text-lp-muted">{mensaje}</span>
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="border-t border-lp-line px-4 py-2 text-right">
        <Ilustrativo />
      </figcaption>
    </figure>
  );
}

/** Inbox con toma humana (ADR-013/015) y avisos por email (ADR-014). */
export function InboxAvisos() {
  return (
    <Seccion id="inbox" tituloId="inbox-titulo">
      <Encabezado
        id="inbox-titulo"
        titulo="El bot atiende. Vos entrás cuando hace falta."
        bajada="Todas las conversaciones de WhatsApp, Instagram y Messenger en una sola bandeja, con lo que escribió el cliente y lo que respondió el bot."
      />
      <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
        <InboxMock />
        <ul className="divide-y divide-lp-line border-y border-lp-line">
          {puntos.map(({ icon: Icon, texto }) => (
            <li key={texto} className="flex gap-3 py-3 text-sm leading-6 md:py-4">
              <Icon className="mt-1 size-4 shrink-0 text-lp-gold-ink" aria-hidden="true" />
              {texto}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-12 border-t border-lp-line pt-8 md:mt-16">
        <div className="flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between">
          <h3 className="text-xl font-semibold tracking-[-0.02em]">Avisos por email, sin entrar al panel</h3>
          <p className="text-sm text-lp-muted">Los resúmenes se apagan desde la configuración del local.</p>
        </div>
        <ul className="mt-6 grid gap-px overflow-hidden rounded-[4px] border border-lp-line bg-lp-line grid-cols-2 lg:grid-cols-4">
          {avisos.map(({ icon: Icon, color, titulo, texto }) => (
            <li key={titulo} className="bg-lp-bg p-4">
              <Icon className="size-4" style={{ color }} aria-hidden="true" />
              <span className="mt-3 block text-sm font-semibold">{titulo}</span>
              <span className="mt-0.5 block text-sm leading-6 text-lp-muted">{texto}</span>
            </li>
          ))}
        </ul>
      </div>
    </Seccion>
  );
}
