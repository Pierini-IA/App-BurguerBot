"use client";

import { motion } from "framer-motion";
import { ClipboardCheck, LayoutDashboard, MessageCircle, UtensilsCrossed } from "lucide-react";
import { Reveal, spring } from "./motion";

const steps = [
  [MessageCircle, "El cliente escribe", "Te habla al WhatsApp del local, como siempre. No tiene que bajar ninguna app."],
  [UtensilsCrossed, "El bot arma el pedido", "Responde con tu menú y tus precios reales, suma los extras y avisa si algo está agotado."],
  [ClipboardCheck, "Llega a la cocina", "Cuando el cliente confirma, el pedido aparece en el panel de cocina sin recargar la página."],
  [LayoutDashboard, "Vos seguís todo", "Desde el panel ves cada pedido, su estado y cómo viene el día."],
] as const;

/** Cómo funciona el bot: cuatro pasos que entran en cadena siguiendo una línea dorada. */
export function HowItWorks() {
  return (
    <section id="como-funciona" className="scroll-mt-20 bg-background py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Cómo funciona el bot</p>
          <h2 className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">Del mensaje a la plancha, sin pasar por el papel.</h2>
          <p className="mt-5 text-muted-foreground">
            El bot no inventa: solo ofrece lo que cargaste en el menú y respeta el stock de tus ingredientes.
          </p>
        </Reveal>
        <motion.ol
          className="relative mt-16 grid gap-6 md:grid-cols-2 lg:grid-cols-4"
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
              className="relative rounded-[24px] border border-border bg-card p-7 text-center"
            >
              <span className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground">
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <p className="mt-6 text-sm font-semibold tabular-nums text-brand-ink">Paso {index + 1}</p>
              <h3 className="mt-1 text-xl font-semibold">{title}</h3>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">{text}</p>
            </motion.li>
          ))}
        </motion.ol>
      </div>
    </section>
  );
}
