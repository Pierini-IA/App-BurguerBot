import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, KeyRound } from "lucide-react";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";

/** Clase de input compartida con el login. */
export const authInputClass =
  "h-12 w-full rounded-lg border border-input bg-card px-4 text-base text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-ring focus:ring-4 focus:ring-ring/15 disabled:opacity-60 aria-[invalid=true]:border-destructive sm:text-sm";

/** Botón principal dorado, igual al de "Ingresar". */
export const authButtonClass =
  "group flex h-12 w-full items-center justify-center gap-3 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-70";

/**
 * Marco de las pantallas de cuenta (recuperar / restablecer contraseña): mismo layout partido
 * que el login, con el panel carbón a la izquierda y el formulario a la derecha.
 */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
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
            <div className="mb-8 grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground">
              <KeyRound className="size-7" aria-hidden="true" />
            </div>
            <p className="text-[clamp(2.2rem,3.2vw,3.1rem)] font-semibold leading-[1.15] tracking-[-0.045em]">
              Recuperá el acceso
              <br />
              <span className="text-primary">en un par de minutos.</span>
            </p>
            <p className="mt-6 max-w-[400px] text-[15px] leading-7 text-frame-muted">
              Te mandamos un enlace a tu email. Sirve una sola vez y vence a los 30 minutos, así tu cuenta queda protegida.
            </p>
          </div>
          <p className="text-xs text-frame-muted">Platto · Pedidos, cocina y bot de WhatsApp</p>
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
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-ink">{eyebrow}</p>
            <h1 className="text-[2.1rem] font-semibold leading-tight tracking-[-0.045em] sm:text-[2.6rem]">{title}</h1>
            <div className="mt-3 text-sm leading-6 text-muted-foreground">{description}</div>
          </div>
          {children}
        </div>

        <footer className="flex items-center justify-between gap-4 pb-6 text-xs text-muted-foreground">
          <Link href="/login" className="inline-flex items-center gap-1.5 rounded hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Volver al login
          </Link>
          <span>© Platto</span>
        </footer>
      </section>
    </main>
  );
}
