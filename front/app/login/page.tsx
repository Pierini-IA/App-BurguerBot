"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ArrowRight, ArrowUpRight, Eye, EyeOff, Grid3x3, LoaderCircle, MessageCircle } from "lucide-react";
import { useAuth } from "@/lib/hooks/useAuth";
import type { ErrorLike } from "@/lib/api/axios";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { homeForRole } from "@/lib/auth/route-access";

// Schema de validación con Zod
const loginSchema = z.object({
  username: z
    .string()
    .min(3, "El usuario tiene que tener al menos 3 caracteres")
    .max(50, "El usuario no puede superar 50 caracteres"),
  password: z.string().min(6, "La contraseña tiene que tener al menos 6 caracteres"),
});

type LoginFormData = z.infer<typeof loginSchema>;

const inputClass =
  "h-12 w-full rounded-lg border border-input bg-card px-4 text-base text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-ring focus:ring-4 focus:ring-ring/15 disabled:opacity-60 aria-[invalid=true]:border-destructive sm:text-sm";

/**
 * Login partido estilo Pierini: a la izquierda el marco carbón con la propuesta de valor,
 * a la derecha el formulario. Redirige según el rol del usuario:
 * - SUPERADMIN → /superadmin
 * - ADMIN → /admin/dashboard
 * - COCINA → /cocina
 * - MOSTRADOR → /mostrador
 * - MOZO → /mozo
 * (la tabla vive en `lib/auth/route-access.ts`)
 */
export default function LoginPage() {
  const router = useRouter();
  const { login, isAuthenticated, isLoading: authLoading, error, clearError, user } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  // Redirigir si ya está autenticado
  useEffect(() => {
    if (isAuthenticated && user) {
      redirectByRole();
    }
  }, [isAuthenticated, user]);

  // Limpiar error cuando se desmonta el componente
  useEffect(() => {
    return () => {
      clearError();
    };
  }, [clearError]);

  const redirectByRole = () => {
    if (!user) return;

    router.push(homeForRole(user.rol));
  };

  const onSubmit = async (data: LoginFormData) => {
    setIsSubmitting(true);
    clearError();

    try {
      await login(data);
      // Redirigir después del login exitoso
      redirectByRole();
    } catch (caught) {
      const err = caught as ErrorLike;
      // El error ya está en el store
      console.error("Error de login:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || authLoading;

  return (
    <main className="min-h-dvh bg-background text-foreground lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)]">
      <aside className="relative hidden min-h-dvh overflow-hidden bg-frame text-frame-foreground lg:flex lg:flex-col">
        <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-48 size-[470px] rounded-full border border-white/[0.07]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-64 -right-48 size-[620px] rounded-full border border-white/[0.08]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 right-0 h-1/2 w-1/2 bg-[radial-gradient(ellipse_at_bottom_right,color-mix(in_oklch,var(--primary)_16%,transparent),transparent_70%)]"
        />

        <div className="relative z-10 flex flex-1 flex-col px-12 py-10 xl:px-16">
          <Link href="/" className="w-fit rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
            <PlattoLogo tone="light" />
          </Link>
          <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center py-14">
            <div className="mb-7 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
              <span className="h-px w-9 bg-primary" />
              Tu local, en orden
            </div>
            <p className="text-[clamp(2.4rem,3.5vw,3.4rem)] font-semibold leading-[1.15] tracking-[-0.045em]">
              Del chat a la cocina,
              <br />
              <span className="text-primary">sin perder un pedido.</span>
            </p>
            <p className="mt-6 max-w-[400px] text-[15px] leading-7 text-frame-muted">
              El bot toma el pedido por WhatsApp, Instagram o Messenger, la cocina lo ve al instante y vos
              seguís todo desde un solo panel.
            </p>

            <figure aria-label="Ejemplo ilustrativo de un pedido por chat" className="relative mt-14 max-w-[410px]">
              <div aria-hidden="true" className="absolute -right-3 -top-4 h-full w-full rounded-2xl border border-white/[0.08] bg-white/[0.03]" />
              <div className="relative rounded-2xl border border-white/10 bg-white/[0.06] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.25)]">
                <div className="mb-5 flex items-center gap-3 border-b border-white/10 pb-4">
                  <div className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
                    <MessageCircle className="size-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">Pedido nuevo</div>
                    <div className="mt-0.5 text-xs text-frame-muted">Llegó por WhatsApp</div>
                  </div>
                  <span className="ml-auto size-2 rounded-full bg-primary" aria-hidden="true" />
                </div>
                <div className="max-w-[78%] rounded-2xl rounded-tl-sm bg-white/[0.09] px-4 py-3 text-xs leading-5 text-frame-foreground/85">
                  Hola, ¿me mandás una grande de muzza y dos empanadas para retirar a las 21:30?
                </div>
                <div className="ml-auto mt-3 max-w-[78%] rounded-2xl rounded-tr-sm bg-primary px-4 py-3 text-xs leading-5 text-primary-foreground">
                  ¡Listo! Lo agendamos para las 21:30. Te aviso cuando esté para retirar.
                </div>
              </div>
              <figcaption className="mt-3 text-[11px] text-frame-muted">Ejemplo ilustrativo</figcaption>
            </figure>
          </div>
          <p className="text-xs text-frame-muted">Platto · Pedidos, cocina y bot para locales gastronómicos</p>
        </div>
      </aside>

      <section className="flex min-h-dvh flex-col px-6 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between pt-5">
          <Link href="/" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:hidden">
            <PlattoLogo />
          </Link>
          <ThemeToggle className="ml-auto size-10 justify-center text-muted-foreground hover:bg-muted hover:text-foreground" />
        </header>

        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-12 sm:py-16">
          <div className="mb-9 sm:mb-11">
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-ink">Panel de Platto</p>
            <h1 className="text-[2.1rem] font-semibold leading-tight tracking-[-0.045em] sm:text-[2.6rem]">Ingresá a tu cuenta</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">Tus pedidos, tu cocina y tu menú te esperan.</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} aria-busy={busy} noValidate className="space-y-6">
            {error ? (
              <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm leading-5 text-destructive">
                <span>{error}</span>
                <button type="button" onClick={clearError} className="shrink-0 font-medium underline underline-offset-2">
                  Cerrar
                </button>
              </div>
            ) : null}

            <div className="space-y-2.5">
              <label htmlFor="username" className="block text-sm font-medium">
                Usuario
              </label>
              <input
                id="username"
                autoComplete="username"
                placeholder="tu usuario"
                autoFocus
                disabled={isSubmitting}
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={errors.username ? "username-error" : undefined}
                className={inputClass}
                {...register("username")}
              />
              {errors.username ? (
                <p id="username-error" className="text-sm text-destructive">
                  {errors.username.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="password" className="block text-sm font-medium">
                  Contraseña
                </label>
                <Link
                  href="/recuperar"
                  className="rounded text-sm font-medium text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Tu contraseña"
                  disabled={isSubmitting}
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? "password-error" : undefined}
                  className={cn(inputClass, "pr-14")}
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

            <button
              type="submit"
              disabled={busy}
              className="group flex h-12 w-full items-center justify-center gap-3 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-70"
            >
              {busy ? (
                <>
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span aria-live="polite">Ingresando…</span>
                </>
              ) : (
                <>
                  Ingresar
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {/* Mozo y mostrador en el dispositivo del salón (ADR-023) */}
          <Link
            href="/login/pin"
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-border text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Grid3x3 className="size-4" aria-hidden="true" />
            Entrar con PIN
          </Link>

          <div className="mt-10 border-t border-border pt-7 text-sm leading-6 text-muted-foreground">
            <p>¿Todavía no usás Platto?</p>
            <Link
              href="/#contacto"
              className="mt-1 inline-flex items-center gap-1.5 font-semibold text-brand-ink underline-offset-4 hover:underline"
            >
              Escribinos y te armamos la cuenta <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-4 pb-6 text-xs text-muted-foreground">
          <Link href="/" className="inline-flex items-center gap-1.5 rounded hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Volver al inicio
          </Link>
          <span>© Platto</span>
        </footer>
      </section>
    </main>
  );
}
