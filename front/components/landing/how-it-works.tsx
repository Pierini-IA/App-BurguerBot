"use client";

import { motion } from "framer-motion";
import { ClipboardCheck, LayoutDashboard, MessagesSquare, UtensilsCrossed } from "lucide-react";
import { canales } from "./channel-icons";
import { Reveal, spring } from "./motion";

const steps = [
  [MessagesSquare, "El cliente escribe", "Por WhatsApp, por Instagram o por Messenger, donde ya te habla. No tiene que bajar ninguna app."],
  [UtensilsCrossed, "El bot arma el pedido", "Responde con tu menú y tus precios reales, suma extras, promos y envío, y avisa si algo está agotado."],
  [ClipboardCheck, "Llega a la cocina", "Cuando el cliente confirma, el pedido aparece en el panel de cocina sin recargar la página."],
  [LayoutDashboard, "Vos seguís todo", "Ves cada pedido y cada conversación. Si un cliente necesita a una persona, la tomás vos."],
] as const;

const detalleCanal: Record<(typeof canales)[number]["id"], string> = {
  whatsapp: "Pedidos y reservas por chat, con el número de tu local.",
  instagram: "Pedidos por mensaje directo y respuestas a comentarios de tus publicaciones.",
  messenger: "Pedidos desde la página de Facebook y respuestas a sus comentarios.",
};

/** Cómo funciona el bot: canales donde atiende y cuatro pasos que entran en cadena. */
export function HowItWorks() {
  return (
    <section id="como-funciona" aria-labelledby="como-funciona-titulo" className="scroll-mt-20 bg-background py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Cómo funciona el bot</p>
          <h2 id="como-funciona-titulo" className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">
            Del chat a la cocina, sin pasar por el papel.
          </h2>
          <p className="mt-5 text-muted-foreground">
            Un mismo bot atiende tus tres canales. No inventa: solo ofrece lo que cargaste en el menú y respeta el stock.
          </p>
        </Reveal>

        <ul aria-label="Canales donde atiende el bot" className="mx-auto mt-12 grid max-w-5xl gap-3 sm:grid-cols-3">
          {canales.map(({ id, nombre, Icon }) => (
            <li key={id} className="flex gap-3 rounded-2xl border border-border bg-muted/50 px-4 py-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-frame text-primary">
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block font-semibold">{nombre}</span>
                <span className="block text-sm leading-5 text-muted-foreground">{detalleCanal[id]}</span>
              </span>
            </li>
          ))}
        </ul>

        <motion.ol
          className="relative mt-10 grid gap-4 md:mt-14 md:grid-cols-2 md:gap-6 lg:grid-cols-4"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.25 }}
          variants={{ visible: { transition: { staggerChildren: 0.25 } } }}
        >
          <motion.span
            aria-hidden
            className="absolute left-[12%] right-[12%] top-[3.25rem] hidden h-0.5 origin-left bg-gradient-to-r from-primary to-primary/30 lg:block"
            variants={{ hidden: { scaleX: 0 }, visible: { scaleX: 1, transition: { duration: 1.2, ease: [0.22, 1, 0.36, 1] } } }}
          />
          {steps.map(([Icon, title, text], index) => (
            <motion.li
              key={title}
              variants={{ hidden: { opacity: 0, y: 30 }, visible: { opacity: 1, y: 0, transition: spring } }}
              className="relative grid grid-cols-[auto_1fr] gap-x-4 rounded-[24px] border border-border bg-card p-5 md:block md:p-7 md:text-center"
            >
              <span className="relative row-span-3 grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground md:mx-auto md:size-14">
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold tabular-nums text-brand-ink md:mt-6">Paso {index + 1}</p>
              <h3 className="mt-1 text-xl font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground md:mt-3">{text}</p>
            </motion.li>
          ))}
        </motion.ol>
      </div>
    </section>
  );
}
