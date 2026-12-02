"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlantillaBot, PlantillaBotId } from "@/types/bot";
import { ETIQUETAS } from "./bot-form";

/**
 * Plantillas rápidas en tarjetas. Aplicar una rellena solo la voz (no el nombre del bot,
 * ni los mensajes, ni el negocio). La marcada es la que coincide con la voz actual del
 * formulario; si la voz no coincide con ninguna, es «a medida».
 */
export function PlantillasSelector({
  plantillas,
  actual,
  onAplicar,
}: {
  plantillas: PlantillaBot[];
  actual: PlantillaBotId | null;
  onAplicar: (p: PlantillaBot) => void;
}) {
  if (plantillas.length === 0) return null;

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {plantillas.map((p) => {
          const elegida = p.id === actual;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={elegida}
              aria-describedby={`plantilla-${p.id}-desc`}
              onClick={() => onAplicar(p)}
              data-testid={`plantilla-${p.id}`}
              className={cn(
                "group relative flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                elegida
                  ? "border-primary bg-primary/10 dark:bg-primary/15"
                  : "border-border bg-card hover:border-muted-foreground/40 hover:bg-muted/50"
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">{p.nombre}</span>
                {elegida ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                    <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                    En uso
                  </span>
                ) : null}
              </span>
              <span id={`plantilla-${p.id}-desc`} className="text-xs leading-5 text-muted-foreground">
                {p.descripcion}
              </span>
              <span className="mt-1 text-[11px] text-muted-foreground">
                {ETIQUETAS.tono[p.voz.tono]} · {ETIQUETAS.registro[p.voz.registro]} · Emojis:{" "}
                {ETIQUETAS.emojis[p.voz.emojis].toLowerCase()}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
        {actual
          ? "Las plantillas cambian solo la voz: el nombre del bot, los mensajes y los datos del negocio quedan como están."
          : "Tu voz está a medida (no coincide con ninguna plantilla). Aplicar una la reemplaza."}
      </p>
    </div>
  );
}
