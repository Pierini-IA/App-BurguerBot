"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import axios from "axios";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, CircleCheck, Eye, EyeOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { AuthShell, authButtonClass, authInputClass } from "@/components/auth/auth-shell";
import { cn } from "@/lib/utils";

// Mismo mínimo que el backend (RestablecerPasswordDTO / UsuarioCreateDTO).
const schema = z
  .object({
    password: z
      .string()
      .min(8, "La contraseña tiene que tener al menos 8 caracteres")
      .max(100, "La contraseña no puede superar 100 caracteres"),
    confirmacion: z.string(),
  })
  .refine((data) => data.password === data.confirmacion, {
    message: "Las contraseñas no coinciden",
    path: ["confirmacion"],
  });

type FormData = z.infer<typeof schema>;

type Estado = { tipo: "form" } | { tipo: "ok" } | { tipo: "token-invalido"; mensaje: string };

function TokenInvalido({ mensaje }: { mensaje: string }) {
  return (
    <AuthShell eyebrow="Enlace no válido" title="Este enlace ya no sirve" description={mensaje}>
      <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-4 text-sm leading-6 text-destructive">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p>Los enlaces vencen a los 30 minutos y sirven una sola vez. Pedí uno nuevo y usá el último que te llegue.</p>
      </div>
      <Link href="/recuperar" className={`${authButtonClass} mt-8`}>
        Pedir un enlace nuevo
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </AuthShell>
  );
}

function RestablecerForm() {
  const token = useSearchParams().get("token") ?? "";
  const [estado, setEstado] = useState<Estado>({ tipo: "form" });
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  if (!token) {
    return <TokenInvalido mensaje="El enlace no tiene el código para restablecer la contraseña. Copialo completo desde el email." />;
  }

  if (estado.tipo === "token-invalido") {
    return <TokenInvalido mensaje={estado.mensaje} />;
  }

  if (estado.tipo === "ok") {
    return (
      <AuthShell eyebrow="Listo" title="Contraseña actualizada" description="Ya podés ingresar a Platto con tu nueva contraseña.">
        <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 px-4 py-4 text-sm leading-6 text-muted-foreground">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-brand-ink" aria-hidden="true" />
          <p>Por seguridad, el enlace que usaste ya no sirve más.</p>
        </div>
        <Link href="/login" className={`${authButtonClass} mt-8`}>
          Ingresar
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </AuthShell>
    );
  }

  const onSubmit = async ({ password }: FormData) => {
    setError(null);
    try {
      await authApi.restablecerPassword(token, password);
      setEstado({ tipo: "ok" });
    } catch (caught) {
      const status = axios.isAxiosError(caught) ? caught.response?.status : undefined;
      if (status === 400) {
        const mensaje = axios.isAxiosError(caught) ? (caught.response?.data as { message?: string })?.message : undefined;
        setEstado({
          tipo: "token-invalido",
          mensaje: mensaje ?? "El enlace para restablecer la contraseña no es válido o ya venció.",
        });
      } else if (status === 429) {
        setError("Demasiados intentos seguidos. Esperá unos minutos y probá de nuevo.");
      } else {
        setError("No pudimos cambiar la contraseña. Revisá tu conexión y probá de nuevo.");
      }
    }
  };

  return (
    <AuthShell eyebrow="Nueva contraseña" title="Elegí tu nueva contraseña" description="Usá al menos 8 caracteres. Después vas a ingresar con esta.">
      <form onSubmit={handleSubmit(onSubmit)} aria-busy={isSubmitting} noValidate className="space-y-6">
        {error ? (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm leading-5 text-destructive">
            {error}
          </div>
        ) : null}

        <div className="space-y-2.5">
          <label htmlFor="password" className="block text-sm font-medium">
            Nueva contraseña
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              autoFocus
              disabled={isSubmitting}
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? "password-error" : undefined}
              className={cn(authInputClass, "pr-14")}
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Ocultar la clave" : "Mostrar la clave"}
              aria-pressed={showPassword}
              disabled={isSubmitting}
              className="absolute inset-y-0 right-1 flex w-12 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-5px] focus-visible:outline-ring"
            >
              {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
            </button>
          </div>
          {errors.password ? (
            <p id="password-error" className="text-sm text-destructive">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-2.5">
          <label htmlFor="confirmacion" className="block text-sm font-medium">
            Repetí la contraseña
          </label>
          <input
            id="confirmacion"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            disabled={isSubmitting}
            aria-invalid={errors.confirmacion ? true : undefined}
            aria-describedby={errors.confirmacion ? "confirmacion-error" : undefined}
            className={authInputClass}
            {...register("confirmacion")}
          />
          {errors.confirmacion ? (
            <p id="confirmacion-error" className="text-sm text-destructive">
              {errors.confirmacion.message}
            </p>
          ) : null}
        </div>

        <button type="submit" disabled={isSubmitting} className={authButtonClass}>
          {isSubmitting ? (
            <>
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span aria-live="polite">Guardando…</span>
            </>
          ) : (
            <>
              Guardar contraseña
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
            </>
          )}
        </button>
      </form>
    </AuthShell>
  );
}

/** `/restablecer?token=...`: el link que llega por email. */
export default function RestablecerPage() {
  // useSearchParams exige un límite de Suspense para que Next pueda prerenderizar la página.
  return (
    <Suspense fallback={null}>
      <RestablecerForm />
    </Suspense>
  );
}
