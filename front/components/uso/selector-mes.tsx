"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { etiquetaMes, etiquetaMesCorta, mesActual, sumarMeses } from "@/lib/uso/mes";

/**
 * Mes anterior / siguiente. No deja pasar del mes actual (en Argentina): el futuro no tiene uso.
 */
export function SelectorMes({ mes, onChange, disabled = false }: { mes: string; onChange: (mes: string) => void; disabled?: boolean }) {
  const anterior = sumarMeses(mes, -1);
  const siguiente = sumarMeses(mes, 1);
  const haySiguiente = siguiente <= mesActual();

  return (
    <div role="group" aria-label="Mes" className="inline-flex items-center gap-1 rounded-sm border border-border bg-card p-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => onChange(anterior)}
        disabled={disabled}
        aria-label={`Mes anterior (${etiquetaMes(anterior)})`}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <p
        aria-live="polite"
        data-testid="mes-elegido"
        className="min-w-36 px-2 text-center text-sm font-semibold first-letter:uppercase tabular-nums"
      >
        <span className="hidden sm:inline">{etiquetaMes(mes)}</span>
        <span className="sm:hidden">{etiquetaMesCorta(mes)}</span>
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => onChange(siguiente)}
        disabled={disabled || !haySiguiente}
        aria-label={`Mes siguiente (${etiquetaMes(siguiente)})`}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  );
}
