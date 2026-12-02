"use client";

import { useState } from "react";
import Link from "next/link";
import axios from "axios";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, LoaderCircle, MailCheck } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { AuthShell, authButtonClass, authInputClass } from "@/components/auth/auth-shell";

const schema = z.object({
  email: z.string().trim().min(1, "Ingresá tu email").email("El email no es válido"),
});

type FormData = z.infer<typeof schema>;

/**
 * Pedir el enlace para restablecer la contraseña. El backend responde igual exista o no la
 * cuenta, así que la pantalla de confirmación tampoco dice si el email está registrado.
 */
export default function RecuperarPage() {
  const [enviadoA, setEnviadoA] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async ({ email }: FormData) => {
    setError(null);
    try {
      await authApi.recuperarPassword(email);
      setEnviadoA(email);
    } catch (caught) {
      if (axios.isAxiosError(caught) && caught.response?.status === 429) {
        setError("Pediste demasiados enlaces seguidos. Esperá unos minutos y probá de nuevo.");
      } else {
        setError("No pudimos procesar el pedido. Revisá tu conexión y probá de nuevo.");
      }
    }
  };

  if (enviadoA) {
    return (
      <AuthShell
        eyebrow="Revisá tu email"
        title="Te mandamos un enlace"
        description={
          <>
            Si <span className="font-medium text-foreground">{enviadoA}</span> corresponde a una cuenta de Platto, en unos
            minutos te llega un email con el enlace para elegir una nueva contraseña.
          </>
        }
      >
        <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 px-4 py-4 text-sm leading-6">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-brand-ink" aria-hidden="true" />
          <p className="text-muted-foreground">
            El enlace vence en 30 minutos y sirve una sola vez. Si no lo ves, revisá la carpeta de spam o{" "}
            <button
              type="button"
              onClick={() => setEnviadoA(null)}
              className="font-semibold text-brand-ink underline-offset-4 hover:underline"
            >
              pedí otro
            </button>
            .
          </p>
        </div>
        <Link href="/login" className={`${authButtonClass} mt-8`}>
          Volver a ingresar
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Recuperar acceso"
      title="¿Olvidaste tu contraseña?"
      description="Escribí el email de tu cuenta y te mandamos un enlace para elegir una nueva."
    >
      <form onSubmit={handleSubmit(onSubmit)} aria-busy={isSubmitting} noValidate className="space-y-6">
        {error ? (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm leading-5 text-destructive">
            {error}
          </div>
        ) : null}

        <div className="space-y-2.5">
          <label htmlFor="email" className="block text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="vos@tulocal.com"
            autoFocus
            disabled={isSubmitting}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
            className={authInputClass}
            {...register("email")}
          />
          {errors.email ? (
            <p id="email-error" className="text-sm text-destructive">
              {errors.email.message}
            </p>
          ) : null}
        </div>

        <button type="submit" disabled={isSubmitting} className={authButtonClass}>
          {isSubmitting ? (
            <>
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span aria-live="polite">Enviando…</span>
            </>
          ) : (
            <>
              Enviar enlace
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="mt-10 border-t border-border pt-7 text-sm leading-6 text-muted-foreground">
        ¿Te acordaste?{" "}
        <Link href="/login" className="font-semibold text-brand-ink underline-offset-4 hover:underline">
          Ingresá a tu cuenta
        </Link>
      </p>
    </AuthShell>
  );
}
