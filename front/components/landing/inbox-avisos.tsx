import { AlertTriangle, BellRing, CalendarDays, Hand, PackageMinus, RotateCcw, Sun } from "lucide-react";
import { InstagramIcon, MessengerIcon, WhatsAppIcon } from "./channel-icons";
import { Reveal } from "./motion";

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
  { icon: PackageMinus, titulo: "Stock bajo", texto: "Cuando un ingrediente llega a su mínimo." },
  { icon: BellRing, titulo: "Errores del bot", texto: "Si el bot no pudo responder, te enterás enseguida." },
  { icon: Sun, titulo: "Resumen diario", texto: "Pedidos, ingresos y lo más vendido de ayer." },
  { icon: CalendarDays, titulo: "Resumen semanal", texto: "La semana completa, en el plan Premium." },
];

/** Maqueta del inbox: conversaciones de los tres canales con su estado. Datos ficticios. */
function InboxMock() {
  return (
    <figure aria-label="Ejemplo ilustrativo: el inbox con conversaciones de WhatsApp, Instagram y Messenger" className="rounded-[28px] border border-border bg-card p-3 shadow-[0_30px_70px_-40px_rgba(0,0,0,0.45)] sm:p-4">
      <ul className="divide-y divide-border">
        {conversaciones.map(({ Icon, canal, cliente, mensaje, estado, resaltada }) => (
          <li key={cliente} className={`flex items-start gap-3 rounded-2xl px-3 py-3.5 ${resaltada ? "bg-primary/10" : ""}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-frame text-primary">
              <Icon className="size-5" />
              <span className="sr-only">{canal}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{cliente}</span>
                <span className={`text-xs font-semibold ${resaltada ? "text-brand-ink" : "text-muted-foreground"}`}>{estado}</span>
              </span>
              <span className="mt-0.5 block truncate text-sm text-muted-foreground">{mensaje}</span>
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="px-3 pb-1 pt-2 text-right text-[11px] text-muted-foreground">Ejemplo ilustrativo</figcaption>
    </figure>
  );
}

/** Inbox con toma humana (ADR-013/015) y avisos por email (ADR-014). */
export function InboxAvisos() {
  return (
    <section id="inbox" aria-labelledby="inbox-titulo" className="scroll-mt-20 bg-background py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center">
          <Reveal>
            <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Inbox</p>
            <h2 id="inbox-titulo" className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">
              El bot atiende. Vos entrás cuando hace falta.
            </h2>
            <p className="mt-5 max-w-xl text-muted-foreground">
              Todas las conversaciones de WhatsApp, Instagram y Messenger en una sola bandeja, con lo que escribió el cliente y lo
              que respondió el bot.
            </p>
            <ul className="mt-8 space-y-4">
              {puntos.map(({ icon: Icon, texto }) => (
                <li key={texto} className="flex gap-3 text-sm leading-6">
                  <Icon className="mt-0.5 size-5 shrink-0 text-brand-ink" aria-hidden="true" />
                  {texto}
                </li>
              ))}
            </ul>
          </Reveal>
          <InboxMock />
        </div>

        <div className="mt-20 rounded-[28px] border border-border bg-muted/50 p-6 sm:p-8">
          <div className="flex flex-col gap-2 md:flex-row md:items-baseline md:justify-between">
            <h3 className="text-2xl font-bold tracking-[-.02em]">Avisos por email, sin entrar al panel</h3>
            <p className="text-sm text-muted-foreground">Los resúmenes se apagan desde la configuración del local.</p>
          </div>
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {avisos.map(({ icon: Icon, titulo, texto }) => (
              <li key={titulo} className="flex gap-3">
                <Icon className="mt-0.5 size-5 shrink-0 text-brand-ink" aria-hidden="true" />
                <span>
                  <span className="block font-semibold">{titulo}</span>
                  <span className="block text-sm leading-6 text-muted-foreground">{texto}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
