"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Wallet } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { cn } from "@/lib/utils";
import { CajaPanel } from "./CajaPanel";
import { HistorialCajas } from "./HistorialCajas";

type Pestania = "turno" | "historial";

const PESTANIAS: Array<{ id: Pestania; etiqueta: string }> = [
  { id: "turno", etiqueta: "Turno actual" },
  { id: "historial", etiqueta: "Historial" },
];

/** Pantalla `/admin/caja`: el turno actual y el historial de cajas cerradas (ADR-022). */
export function CajaView() {
  const [pestania, setPestania] = useState<Pestania>("turno");
  const refs = useRef<Record<Pestania, HTMLButtonElement | null>>({ turno: null, historial: null });

  // Flechas izquierda/derecha entre pestañas (patrón ARIA de tabs).
  const moverConTeclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = PESTANIAS.findIndex((p) => p.id === pestania);
    const siguiente = PESTANIAS[(i + (e.key === "ArrowRight" ? 1 : PESTANIAS.length - 1)) % PESTANIAS.length].id;
    setPestania(siguiente);
    refs.current[siguiente]?.focus();
  };

  return (
    <div>
      <SectionHeader
        eyebrow="Negocio"
        title="Caja"
        icon={Wallet}
        description="Abrí la caja al empezar el turno, anotá el efectivo que entra o sale y, al terminar, contá la plata: Platto te muestra cuánto tendría que haber y la diferencia."
      />

      <div
        role="tablist"
        aria-label="Secciones de la caja"
        className="mb-6 inline-flex gap-1 rounded-md border border-border p-1"
        onKeyDown={moverConTeclado}
      >
        {PESTANIAS.map((p) => {
          const activa = pestania === p.id;
          return (
            <button
              key={p.id}
              ref={(el) => {
                refs.current[p.id] = el;
              }}
              type="button"
              role="tab"
              id={`caja-tab-${p.id}`}
              aria-selected={activa}
              aria-controls={activa ? `caja-panel-${p.id}` : undefined}
              tabIndex={activa ? 0 : -1}
              onClick={() => setPestania(p.id)}
              className={cn(
                "min-h-10 rounded-sm px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                activa ? "bg-frame text-frame-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {p.etiqueta}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`caja-panel-${pestania}`} aria-labelledby={`caja-tab-${pestania}`}>
        {pestania === "turno" ? <CajaPanel /> : <HistorialCajas />}
      </div>
    </div>
  );
}
