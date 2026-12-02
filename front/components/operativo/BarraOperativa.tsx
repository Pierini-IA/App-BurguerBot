"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth } from "@/lib/hooks/useAuth";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

/** Botón de ícono de la barra: 56 px, foco visible y siempre con `aria-label`. */
export const CLASE_BOTON_ICONO =
  "inline-flex size-14 shrink-0 items-center justify-center rounded-xl text-frame-foreground transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary [&_svg]:size-6";

interface Metrica {
  numero: string;
  etiqueta: string;
}

interface BarraOperativaProps {
  /** Nombre del local (o el de la sección si todavía no cargó). */
  titulo: string;
  seccion: string;
  metricas: Metrica[];
  conectado: boolean;
  /** Botones extra a la izquierda del tema (ej. sonido). */
  acciones?: ReactNode;
}

/**
 * Barra superior de las pantallas operativas (Cocina, Mostrador): local, métricas
 * de la cola, estado del tiempo real, tema y cerrar sesión. Siempre en el marco
 * carbón de la marca, así se lee igual en claro y en oscuro.
 */
export function BarraOperativa({ titulo, seccion, metricas, conectado, acciones }: BarraOperativaProps) {
  const { logout } = useAuth();
  const router = useRouter();

  const cerrarSesion = () => {
    logout();
    router.push("/login");
  };

  return (
    <header className="flex flex-none flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-frame px-4 py-2 text-frame-foreground sm:px-6">
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="truncate font-condensed text-2xl font-bold tracking-wide sm:text-3xl">{titulo}</h1>
        <span className="text-base text-frame-muted">{seccion}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-6">
          {metricas.map((m) => (
            <p key={m.etiqueta} className="flex items-baseline gap-2">
              <span className="font-condensed text-3xl leading-none font-bold tabular-nums">{m.numero}</span>
              <span className="text-sm text-frame-muted">{m.etiqueta}</span>
            </p>
          ))}
        </div>

        <p className="flex items-center gap-2 text-sm" role="status">
          <span
            aria-hidden="true"
            className={cn(
              "size-3 rounded-full",
              conectado ? "bg-primary motion-safe:animate-pulse" : "bg-frame-muted"
            )}
          />
          <span className={conectado ? "text-frame-foreground" : "text-frame-muted"}>
            {conectado ? "en vivo" : "sin conexión"}
          </span>
        </p>

        <div className="flex items-center gap-1">
          {acciones}
          <ThemeToggle className={CLASE_BOTON_ICONO} />
          <button type="button" onClick={cerrarSesion} aria-label="Cerrar sesión" className={CLASE_BOTON_ICONO}>
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

/** Aviso bajo la barra cuando no hay WebSocket (se refresca por polling). */
export function AvisoSinConexion() {
  return (
    <p
      role="alert"
      className="flex-none border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 sm:px-6 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      Sin conexión en vivo. Reintentando y actualizando los pedidos cada 15 segundos.
    </p>
  );
}
