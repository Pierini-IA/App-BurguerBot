"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Diapositiva {
  id: string;
  titulo: string;
  /** Texto bajo el título. */
  texto?: ReactNode;
  /** Mini escena; sus piezas usan las clases `lp-in`, `lp-grow-*`, etc. y se animan al activarse. */
  visual: ReactNode;
  /** Color de acento de la tarjeta (solo decorativo: barras, marcas; nunca texto). */
  acento?: string;
}

const QUERY_REDUCIDO = "(prefers-reduced-motion: reduce)";

function useMovimientoReducido() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(QUERY_REDUCIDO);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(QUERY_REDUCIDO).matches,
    () => false
  );
}

const boton =
  "grid size-9 place-items-center rounded-[4px] border border-lp-line-strong text-lp-fg transition-colors hover:bg-lp-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink";

/**
 * Carrusel de tarjetas que rotan solas (cada `intervalo` ms) y con controles: flechas, puntos,
 * teclado (← →, Inicio, Fin) y pausa. Se pausa con el mouse encima o con el foco adentro; con
 * "reducir movimiento" no rota solo. Patrón de carrusel de la WAI-ARIA APG.
 */
export function Carrusel({
  etiqueta,
  diapositivas,
  intervalo = 5000,
  className,
}: {
  etiqueta: string;
  diapositivas: Diapositiva[];
  intervalo?: number;
  className?: string;
}) {
  const id = useId();
  const total = diapositivas.length;
  const [activa, setActiva] = useState(0);
  const [rotando, setRotando] = useState(true);
  const [encima, setEncima] = useState(false);
  const [foco, setFoco] = useState(false);
  const reducido = useMovimientoReducido();
  const viewport = useRef<HTMLDivElement>(null);
  const pista = useRef<HTMLDivElement>(null);

  const autoRotando = rotando && !reducido;
  const corriendo = autoRotando && !encima && !foco;

  const ir = useCallback((i: number) => setActiva(((i % total) + total) % total), [total]);

  useEffect(() => {
    if (!corriendo) return;
    const t = window.setInterval(() => setActiva((a) => (a + 1) % total), intervalo);
    return () => window.clearInterval(t);
  }, [corriendo, intervalo, total]);

  // Corre la pista para que la activa quede a la izquierda (sin dejar hueco al final).
  useEffect(() => {
    const ajustar = () => {
      const vp = viewport.current;
      const tr = pista.current;
      const card = tr?.children[activa] as HTMLElement | undefined;
      if (!vp || !tr || !card) return;
      const max = Math.max(0, tr.scrollWidth - vp.clientWidth);
      tr.style.transform = `translate3d(${-Math.min(card.offsetLeft, max)}px,0,0)`;
    };
    ajustar();
    window.addEventListener("resize", ajustar);
    return () => window.removeEventListener("resize", ajustar);
  }, [activa]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const acciones: Record<string, () => void> = {
      ArrowRight: () => ir(activa + 1),
      ArrowLeft: () => ir(activa - 1),
      Home: () => ir(0),
      End: () => ir(total - 1),
    };
    const accion = acciones[e.key];
    if (accion) {
      e.preventDefault();
      accion();
    }
  };

  return (
    <div
      role="region"
      aria-roledescription="carrusel"
      aria-label={etiqueta}
      className={cn("relative", className)}
      onMouseEnter={() => setEncima(true)}
      onMouseLeave={() => setEncima(false)}
      onFocus={() => setFoco(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFoco(false);
      }}
      onKeyDown={onKeyDown}
    >
      <div ref={viewport} className="overflow-hidden">
        <div
          ref={pista}
          id={`${id}-pista`}
          className="flex gap-4 transition-transform duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
        >
          {diapositivas.map((d, i) => (
            <div
              key={d.id}
              role="group"
              aria-roledescription="diapositiva"
              aria-label={`${i + 1} de ${total}: ${d.titulo}`}
              data-active={i === activa}
              style={d.acento ? ({ "--acento": d.acento } as React.CSSProperties) : undefined}
              className="relative flex w-[86%] shrink-0 flex-col overflow-hidden rounded-[4px] border border-lp-line bg-lp-panel sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-x-0 top-0 h-0.5 origin-left bg-[var(--acento,var(--lp-gold))] transition-transform duration-500",
                  i === activa ? "scale-x-100" : "scale-x-0"
                )}
              />
              <div aria-hidden="true" className="h-40 border-b sm:h-44 border-lp-line bg-lp-bg p-4">
                {d.visual}
              </div>
              <div className="p-5">
                <h3 className="flex items-center gap-2 text-base font-semibold tracking-[-0.01em]">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-[1px] bg-[var(--acento,var(--lp-gold))]" />
                  {d.titulo}
                </h3>
                {d.texto ? <p className="mt-1.5 text-sm leading-6 text-lp-muted">{d.texto}</p> : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button type="button" className={boton} onClick={() => ir(activa - 1)} aria-controls={`${id}-pista`} aria-label="Anterior">
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className={boton} onClick={() => ir(activa + 1)} aria-controls={`${id}-pista`} aria-label="Siguiente">
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
        <div className="ml-2 flex flex-wrap items-center">
          {diapositivas.map((d, i) => (
            <button
              key={d.id}
              type="button"
              onClick={() => ir(i)}
              aria-label={`Ver ${d.titulo}`}
              aria-current={i === activa ? "true" : undefined}
              aria-controls={`${id}-pista`}
              className="group/punto grid h-9 w-6 place-items-center rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-lp-gold-ink"
            >
              <span
                className={cn(
                  "block h-0.5 transition-all duration-300",
                  i === activa ? "w-5 bg-lp-gold-ink" : "w-3 bg-lp-line-strong group-hover/punto:bg-lp-muted"
                )}
              />
            </button>
          ))}
        </div>
        {reducido ? null : (
          <button
            type="button"
            className={cn(boton, "ml-auto")}
            onClick={() => setRotando((r) => !r)}
            aria-label={rotando ? "Pausar la rotación" : "Reanudar la rotación"}
          >
            {rotando ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </button>
        )}
      </div>
      {/* Cortés: anuncia el cambio solo cuando no está rotando sola (si no, sería ruido). */}
      <p aria-live={autoRotando && !foco ? "off" : "polite"} className="sr-only">
        {`${activa + 1} de ${total}: ${diapositivas[activa].titulo}`}
      </p>
    </div>
  );
}
