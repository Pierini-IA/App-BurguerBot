"use client";

import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, MessageCircle, Send } from "lucide-react";
import { env } from "@/lib/config/env";
import { contactoApi } from "@/lib/api/contacto";
import { cn } from "@/lib/utils";

// Mismos límites que el backend (ContactoDTO): si el front deja pasar algo, el back responde 400.
const contactSchema = z.object({
  nombre: z.string().trim().min(2, "Contanos tu nombre").max(100, "El nombre no puede superar 100 caracteres"),
  email: z
    .string()
    .trim()
    .min(1, "Dejanos tu email para responderte")
    .max(255, "El email no puede superar 255 caracteres")
    .email("Revisá el email, parece incompleto"),
  telefono: z
    .string()
    .trim()
    .max(30, "El teléfono no puede superar 30 caracteres")
    .regex(/^[0-9+\s()-]*$/, "Usá solo números, espacios, +, guiones o paréntesis")
    .optional(),
  negocio: z.string().trim().max(120, "El nombre no puede superar 120 caracteres").optional(),
  mensaje: z
    .string()
    .trim()
    .min(10, "Contanos un poco más (al menos 10 caracteres)")
    .max(2000, "El mensaje no puede superar 2000 caracteres"),
  // Honeypot: oculto para personas; si un bot lo completa, el backend descarta el envío.
  sitioWeb: z.string().optional(),
});

type ContactFormData = z.infer<typeof contactSchema>;

const inputClass =
  "w-full rounded-[3px] border border-lp-line-strong bg-lp-bg px-3.5 py-2.5 text-sm font-normal text-lp-fg outline-none transition-colors placeholder:text-lp-muted focus:border-lp-gold-ink focus:ring-2 focus:ring-lp-gold/30 aria-[invalid=true]:border-destructive";

function whatsappUrl(text: string) {
  return `https://wa.me/${env.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

const vacioAUndefined = (s?: string) => (s && s.trim() ? s.trim() : undefined);

/**
 * Contacto de la landing: el formulario manda el mensaje al buzón de Platto
 * (`POST /api/public/contacto`) y le llega un acuse al remitente. WhatsApp queda como
 * alternativa directa.
 */
export function Contact() {
  const [sent, setSent] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormData>({ resolver: zodResolver(contactSchema) });

  // Al confirmar el envío, el foco va al mensaje de éxito (lectores de pantalla y teclado).
  useEffect(() => {
    if (sent) statusRef.current?.focus();
  }, [sent]);

  const onSubmit = async (data: ContactFormData) => {
    setSubmitError(null);
    try {
      await contactoApi.enviar({
        nombre: data.nombre.trim(),
        email: data.email.trim(),
        telefono: vacioAUndefined(data.telefono),
        negocio: vacioAUndefined(data.negocio),
        mensaje: data.mensaje.trim(),
        sitioWeb: vacioAUndefined(data.sitioWeb),
      });
      setSent(true);
      reset();
    } catch (caught) {
      const status = axios.isAxiosError(caught) ? caught.response?.status : undefined;
      if (status === 429) {
        setSubmitError("Recibimos varios mensajes seguidos. Probá de nuevo en un rato o escribinos por WhatsApp.");
      } else if (status === 400) {
        setSubmitError("Revisá los datos del formulario y probá de nuevo.");
      } else {
        setSubmitError("No pudimos enviar el mensaje. Revisá tu conexión o escribinos por WhatsApp.");
      }
    }
  };

  const field = (name: keyof ContactFormData) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `contacto-${name}-error` : undefined,
  });

  const errorText = (name: keyof ContactFormData) =>
    errors[name] ? (
      <span id={`contacto-${name}-error`} className="text-xs font-normal text-destructive">
        {errors[name]?.message}
      </span>
    ) : null;

  return (
    <section id="contacto" aria-labelledby="contacto-titulo" className="scroll-mt-16 border-t border-lp-line">
      <div className="mx-auto grid max-w-[76rem] gap-12 border-lp-line px-5 py-14 sm:px-8 md:py-24 lg:grid-cols-[.9fr_1.1fr] lg:gap-20 xl:border-x">
        <div>
          <h2 id="contacto-titulo" className="text-balance text-[2.1rem] font-semibold leading-[1.02] tracking-[-0.04em] sm:text-5xl">
            Probalo con el menú de tu local.
          </h2>
          <p className="mt-6 max-w-lg text-pretty text-base leading-7 text-lp-muted sm:text-lg sm:leading-8">
            Te mostramos Platto funcionando con tus productos y vemos juntos qué plan te conviene. Sin costo y sin compromiso.
          </p>
          <a
            href={whatsappUrl("Hola, quiero ver una demo de Platto.")}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-[4px] border border-lp-line-strong px-5 text-sm font-semibold transition-colors hover:bg-lp-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink"
          >
            <MessageCircle className="size-4" aria-hidden="true" /> Escribinos por WhatsApp
            <span className="sr-only">(se abre en una pestaña nueva)</span>
          </a>
        </div>

        <div className="rounded-[4px] border border-lp-line bg-lp-panel p-6 sm:p-8">
          {sent ? (
            <div ref={statusRef} tabIndex={-1} role="status" className="py-10 text-center outline-none">
              <p className="text-2xl font-semibold">¡Gracias!</p>
              <p className="mt-3 text-lp-muted">
                Recibimos tu mensaje. Te mandamos un email de confirmación y te respondemos a la brevedad para coordinar la demo.
              </p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="mt-6 rounded-[2px] text-sm font-semibold text-lp-gold-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lp-gold-ink"
              >
                Enviar otro mensaje
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              aria-describedby="contacto-ayuda"
              className="relative grid gap-5 sm:grid-cols-2"
            >
              <p id="contacto-ayuda" className="text-sm font-semibold sm:col-span-2">
                Dejanos tus datos y te escribimos. Los campos marcados con * son obligatorios.
              </p>
              <label className="grid gap-2 text-sm font-medium">
                <span>
                  Tu nombre <span aria-hidden="true">*</span>
                </span>
                <input
                  autoComplete="name"
                  aria-required="true"
                  className={inputClass}
                  {...field("nombre")}
                  {...register("nombre")}
                />
                {errorText("nombre")}
              </label>
              <label className="grid gap-2 text-sm font-medium">
                <span>
                  Email <span aria-hidden="true">*</span>
                </span>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  aria-required="true"
                  className={inputClass}
                  {...field("email")}
                  {...register("email")}
                />
                {errorText("email")}
              </label>
              <label className="grid gap-2 text-sm font-medium">
                <span>
                  Teléfono <span className="font-normal text-lp-muted">(opcional)</span>
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  className={inputClass}
                  {...field("telefono")}
                  {...register("telefono")}
                />
                {errorText("telefono")}
              </label>
              <label className="grid gap-2 text-sm font-medium">
                <span>
                  Nombre del local <span className="font-normal text-lp-muted">(opcional)</span>
                </span>
                <input autoComplete="organization" className={inputClass} {...field("negocio")} {...register("negocio")} />
                {errorText("negocio")}
              </label>
              <label className="grid gap-2 text-sm font-medium sm:col-span-2">
                <span>
                  Mensaje <span aria-hidden="true">*</span>
                </span>
                <textarea
                  rows={4}
                  aria-required="true"
                  placeholder="Contanos qué vendés y cómo tomás pedidos hoy."
                  className={cn(inputClass, "resize-none")}
                  {...field("mensaje")}
                  {...register("mensaje")}
                />
                {errorText("mensaje")}
              </label>

              {/* Honeypot: fuera de pantalla, fuera del orden de tabulación y oculto a lectores. */}
              <div aria-hidden="true" className="absolute -left-[9999px] top-auto size-px overflow-hidden">
                <label>
                  Sitio web
                  <input type="text" tabIndex={-1} autoComplete="off" {...register("sitioWeb")} />
                </label>
              </div>

              {submitError ? (
                <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
                  {submitError}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-h-11 items-center justify-center rounded-[4px] bg-lp-gold px-5 text-sm font-semibold text-lp-on-gold transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink disabled:cursor-not-allowed disabled:opacity-70 sm:col-span-2"
              >
                {isSubmitting ? (
                  <>
                    Enviando <Loader2 className="ml-2 size-4 animate-spin" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    Quiero una demo <Send className="ml-2 size-4" aria-hidden="true" />
                  </>
                )}
              </button>
              <p className="text-xs text-lp-muted sm:col-span-2">
                Usamos tus datos solo para responderte. Te llega una copia de confirmación por email.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
