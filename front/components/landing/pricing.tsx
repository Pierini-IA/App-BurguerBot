"use client";

import { motion } from "framer-motion";
import { ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Reveal, spring } from "./motion";

interface Plan {
  id: string;
  nombre: string;
  descripcion: string;
  setupInicial: number;
  precioMensual: number;
  destacado?: boolean;
  features: string[];
}

/** Los planes y precios son los del backend (`PlanSuscripcion`). Solo se listan funciones que ya existen. */
const planes: Plan[] = [
  {
    id: "basico",
    nombre: "Básico",
    descripcion: "Para ordenar el local: menú, stock, mesas y cocina.",
    setupInicial: 100000,
    precioMensual: 35000,
    features: [
      "Panel web de administración",
      "Menú, categorías y extras",
      "Stock por ingrediente con recetas",
      "Mesas",
      "Panel de cocina y mostrador",
      "Resumen del día",
    ],
  },
  {
    id: "estandar",
    nombre: "Estándar",
    descripcion: "Para tomar pedidos y reservas por WhatsApp sin estar pendiente del celular.",
    setupInicial: 180000,
    precioMensual: 75000,
    destacado: true,
    features: [
      "Todo lo del plan Básico",
      "Bot de WhatsApp que toma pedidos",
      "Reservas, también por WhatsApp",
      "Pedidos en cocina en tiempo real",
    ],
  },
  {
    id: "premium",
    nombre: "Premium",
    descripcion: "Para locales con más movimiento que quieren medir qué se vende.",
    setupInicial: 250000,
    precioMensual: 125000,
    features: ["Todo lo del plan Estándar", "Reportes avanzados de ventas", "Productos más pedidos", "Soporte prioritario"],
  },
];

const ars = (value: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);

export function Pricing() {
  return (
    <section id="planes" className="relative scroll-mt-20 overflow-hidden bg-background py-20 md:py-28">
      <div aria-hidden className="pointer-events-none absolute -right-32 bottom-0 size-[30rem] rounded-full bg-primary/10 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Planes</p>
          <h2 className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">Elegí según cómo trabaja tu local.</h2>
          <p className="mt-5 text-muted-foreground">
            Un pago inicial por la puesta en marcha (cargamos tu menú y conectamos el WhatsApp) y después un abono mensual.
          </p>
        </Reveal>
        <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-3">
          {planes.map((plan) => {
            const dark = plan.destacado;
            return (
              <motion.article
                key={plan.id}
                whileHover={{ y: -6 }}
                transition={spring}
                className={cn(
                  "relative flex flex-col rounded-[28px] border p-8",
                  dark ? "border-frame bg-frame text-frame-foreground shadow-[0_40px_80px_-30px_rgba(0,0,0,.45)] lg:-my-3 lg:py-11" : "border-border bg-card"
                )}
              >
                {dark ? (
                  <span className="absolute right-6 top-6 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                    Incluye el bot
                  </span>
                ) : null}
                <p className={cn("text-xs font-semibold uppercase tracking-[.16em]", dark ? "text-primary" : "text-brand-ink")}>Plan</p>
                <h3 className="mt-2 text-3xl font-bold tracking-[-.03em]">{plan.nombre}</h3>
                <p className={cn("mt-3 min-h-12 text-sm leading-6", dark ? "text-frame-muted" : "text-muted-foreground")}>{plan.descripcion}</p>
                <div className={cn("my-7 border-y py-5", dark ? "border-white/15" : "border-border")}>
                  <p className="flex items-baseline text-4xl font-bold tracking-[-.03em]">
                    {ars(plan.precioMensual)}
                    <span className={cn("ml-1 text-sm font-medium", dark ? "text-frame-muted" : "text-muted-foreground")}>/ mes</span>
                  </p>
                  <p className={cn("mt-1 text-xs", dark ? "text-frame-muted" : "text-muted-foreground")}>
                    + {ars(plan.setupInicial)} de puesta en marcha, una sola vez
                  </p>
                </div>
                <ul className="flex-1 space-y-3">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex gap-3 text-sm">
                      <span
                        className={cn(
                          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
                          dark ? "bg-primary text-primary-foreground" : "bg-primary/15 text-brand-ink"
                        )}
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                      </span>
                      {feature}
                    </li>
                  ))}
                </ul>
                <a
                  href="#contacto"
                  className={cn(
                    "mt-8 flex min-h-12 items-center justify-center rounded-full px-6 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
                    dark
                      ? "bg-primary text-primary-foreground hover:brightness-95"
                      : "border border-border text-foreground hover:border-foreground/40 hover:bg-muted"
                  )}
                >
                  Consultar por {plan.nombre}
                  <ArrowRight className="ml-2 size-4" aria-hidden="true" />
                </a>
              </motion.article>
            );
          })}
        </div>
        <p className="mt-10 text-center text-sm text-muted-foreground">Precios en pesos argentinos, con IVA incluido.</p>
      </div>
    </section>
  );
}
