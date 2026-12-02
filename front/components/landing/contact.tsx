"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MessageCircle, Send } from "lucide-react";
import { env } from "@/lib/config/env";
import { cn } from "@/lib/utils";

const contactSchema = z.object({
  nombre: z.string().min(2, "Contanos tu nombre").max(100, "El nombre no puede superar 100 caracteres"),
  local: z.string().min(2, "Contanos cómo se llama tu local").max(100, "El nombre no puede superar 100 caracteres"),
  telefono: z
    .string()
    .regex(/^[0-9+\s()-]+$/, "Usá solo números, espacios o +")
    .min(8, "El teléfono parece incompleto")
    .max(20, "El teléfono no puede superar 20 caracteres"),
  mensaje: z.string().max(1000, "El mensaje no puede superar 1000 caracteres").optional(),
});

type ContactFormData = z.infer<typeof contactSchema>;

const inputClass =
  "w-full rounded-xl border border-input bg-card px-4 py-3 text-sm font-normal text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-ring focus:ring-4 focus:ring-ring/15 aria-[invalid=true]:border-destructive";

function whatsappUrl(text: string) {
  return `https://wa.me/${env.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

/**
 * Contacto de la landing. Por ahora no hay backend de contacto: el formulario arma el mensaje
 * y abre WhatsApp con los datos cargados (lo decimos en pantalla, sin prometer un envío por mail).
 */
export function Contact() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ContactFormData>({ resolver: zodResolver(contactSchema) });

  const onSubmit = (data: ContactFormData) => {
    const text = [
      `Hola, soy ${data.nombre} de ${data.local}.`,
      `Mi teléfono: ${data.telefono}.`,
      data.mensaje ? `\n${data.mensaje}` : "Quiero ver una demo de Platto.",
    ].join("\n");
    window.open(whatsappUrl(text), "_blank", "noopener,noreferrer");
    setSent(true);
    reset();
  };

  const field = (name: keyof ContactFormData) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  const errorText = (name: keyof ContactFormData) =>
    errors[name] ? (
      <span id={`${name}-error`} className="text-xs font-normal text-destructive">
        {errors[name]?.message}
      </span>
    ) : null;

  return (
    <section id="contacto" className="scroll-mt-20 bg-frame py-20 text-frame-foreground md:py-28">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 md:px-8 lg:grid-cols-[.9fr_1.1fr] lg:gap-20">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-primary">Demo</p>
          <h2 className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">Probalo con el menú de tu local.</h2>
          <p className="mt-6 max-w-lg text-lg leading-8 text-frame-foreground/75">
            Te mostramos Platto funcionando con tus productos y vemos juntos qué plan te conviene. Sin costo y sin compromiso.
          </p>
          <a
            href={whatsappUrl("Hola, quiero ver una demo de Platto.")}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-full border border-white/20 px-6 text-sm font-semibold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <MessageCircle className="size-4" aria-hidden="true" /> Escribinos por WhatsApp
          </a>
        </div>

        <div className="rounded-3xl bg-card p-7 text-card-foreground shadow-2xl sm:p-9">
          {sent ? (
            <div role="status" className="py-10 text-center">
              <p className="text-2xl font-semibold">¡Gracias!</p>
              <p className="mt-3 text-muted-foreground">
                Te abrimos WhatsApp con tus datos. Mandá el mensaje y te respondemos para coordinar la demo.
              </p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="mt-6 text-sm font-semibold text-brand-ink underline underline-offset-4"
              >
                Cargar otros datos
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
              <p className="text-sm font-semibold sm:col-span-2">Dejanos tus datos y seguimos por WhatsApp</p>
              <label className="grid gap-2 text-sm font-medium">
                Tu nombre
                <input autoComplete="name" className={inputClass} {...field("nombre")} {...register("nombre")} />
                {errorText("nombre")}
              </label>
              <label className="grid gap-2 text-sm font-medium">
                Teléfono
                <input type="tel" inputMode="tel" autoComplete="tel" className={inputClass} {...field("telefono")} {...register("telefono")} />
                {errorText("telefono")}
              </label>
              <label className="grid gap-2 text-sm font-medium sm:col-span-2">
                Nombre del local
                <input autoComplete="organization" className={inputClass} {...field("local")} {...register("local")} />
                {errorText("local")}
              </label>
              <label className="grid gap-2 text-sm font-medium sm:col-span-2">
                <span>
                  Mensaje <span className="font-normal text-muted-foreground">(opcional)</span>
                </span>
                <textarea rows={3} className={cn(inputClass, "resize-none")} {...field("mensaje")} {...register("mensaje")} />
                {errorText("mensaje")}
              </label>
              <button
                type="submit"
                className="flex min-h-12 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:col-span-2"
              >
                Quiero una demo <Send className="ml-2 size-4" aria-hidden="true" />
              </button>
              <p className="text-xs text-muted-foreground sm:col-span-2">Al enviar se abre WhatsApp con este mensaje armado.</p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
