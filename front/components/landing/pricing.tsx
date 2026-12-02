import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { ctaPrimario, ctaSecundario, Encabezado, Seccion } from "./ui";

interface Plan {
  id: string;
  nombre: string;
  descripcion: string;
  setupInicial: number;
  precioMensual: number;
  destacado?: boolean;
  features: string[];
}

/**
 * Los planes y precios son los del backend (`PlanSuscripcion`). Los ítems siguen el gating de
 * `PlanFeatureMatrix`: el bot (todos los canales), el inbox y las reservas son de Estándar en
 * adelante; los reportes avanzados y el resumen semanal, de Premium. Solo se listan funciones
 * que ya existen.
 */
const planes: Plan[] = [
  {
    id: "basico",
    nombre: "Básico",
    descripcion: "Para ordenar el local: menú, stock, mesas y cocina, sin bot.",
    setupInicial: 100000,
    precioMensual: 35000,
    features: [
      "Panel web con usuarios por rol",
      "Menú, categorías, extras y promos",
      "Stock por receta y productos simples",
      "Mesas",
      "Cocina en tiempo real y mostrador",
      "Resumen diario y avisos de stock por email",
    ],
  },
  {
    id: "estandar",
    nombre: "Estándar",
    descripcion: "Para tomar pedidos y reservas por chat sin estar pendiente del celular.",
    setupInicial: 180000,
    precioMensual: 75000,
    destacado: true,
    features: [
      "Todo lo del plan Básico",
      "Bot que toma pedidos por WhatsApp, Instagram y Messenger",
      "Respuestas a comentarios de Instagram y Facebook",
      "Editor del bot y simulador",
      "Inbox con toma humana",
      "Reservas, también desde el chat",
      "Delivery con costo de envío",
    ],
  },
  {
    id: "premium",
    nombre: "Premium",
    descripcion: "Para locales con más movimiento que quieren medir qué se vende.",
    setupInicial: 250000,
    precioMensual: 125000,
    features: [
      "Todo lo del plan Estándar",
      "Reportes avanzados de ventas",
      "Productos más pedidos",
      "Resumen semanal por email",
      "Soporte prioritario",
    ],
  },
];

const ars = (value: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);

export function Pricing() {
  return (
    <Seccion id="planes" tituloId="planes-titulo">
      <Encabezado
        id="planes-titulo"
        titulo="Elegí según cómo trabaja tu local."
        bajada="Un pago inicial por la puesta en marcha (cargamos tu menú y conectamos tus canales) y después un abono mensual."
      />
      <div className="-mx-5 mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:px-0 md:mt-14 lg:grid lg:snap-none lg:grid-cols-3 lg:gap-px lg:overflow-hidden lg:rounded-[4px] lg:border lg:border-lp-line lg:bg-lp-line lg:p-0">
        {planes.map((plan) => (
          <article
            key={plan.id}
            className={cn(
              "relative flex w-[85%] shrink-0 snap-start flex-col rounded-[4px] border border-lp-line p-6 sm:w-[60%] sm:p-8 lg:w-auto lg:rounded-none lg:border-0",
              plan.destacado ? "bg-lp-panel" : "bg-lp-bg"
            )}
          >
            {plan.destacado ? <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-lp-gold" /> : null}
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-2xl font-semibold tracking-[-0.03em]">{plan.nombre}</h3>
              {plan.destacado ? (
                <span className="rounded-[3px] border border-lp-gold px-2 py-0.5 text-xs font-semibold text-lp-gold-ink">Incluye el bot</span>
              ) : null}
            </div>
            <p className="mt-2 min-h-12 text-sm leading-6 text-lp-muted">{plan.descripcion}</p>
            <div className="my-6 border-y border-lp-line py-5">
              <p className="flex items-baseline text-4xl font-semibold tracking-[-0.04em]">
                {ars(plan.precioMensual)}
                <span className="ml-1 text-sm font-medium tracking-normal text-lp-muted">/ mes</span>
              </p>
              <p className="mt-1 text-xs text-lp-muted">+ {ars(plan.setupInicial)} de puesta en marcha, una sola vez</p>
            </div>
            <ul className="flex-1 space-y-2.5">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2.5 text-sm leading-6">
                  <Check
                    className={cn("mt-1 size-4 shrink-0", plan.destacado ? "text-lp-gold-ink" : "text-lp-muted")}
                    strokeWidth={2.5}
                    aria-hidden="true"
                  />
                  {feature}
                </li>
              ))}
            </ul>
            <a href="#contacto" className={cn("mt-8", plan.destacado ? ctaPrimario : ctaSecundario)}>
              Consultar por {plan.nombre}
            </a>
          </article>
        ))}
      </div>
      <p className="mt-6 text-sm text-lp-muted">Precios en pesos argentinos, con IVA incluido.</p>
    </Seccion>
  );
}
