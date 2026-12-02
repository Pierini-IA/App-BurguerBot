import { StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";

interface NotaItemProps {
  texto: string;
  /** Cocina y mostrador la muestran más grande (se lee a distancia). */
  grande?: boolean;
  className?: string;
}

/**
 * Observación de un ítem ("sin cebolla", "bien cocida"): una nota destacada pero neutral. No es un
 * error, así que no va en rojo (ADR-017); el recuadro y el ícono alcanzan para que no se pase.
 */
export function NotaItem({ texto, grande, className }: NotaItemProps) {
  return (
    <p
      data-testid="nota-item"
      className={cn(
        "flex items-start gap-1.5 rounded-md border border-border bg-muted px-2 py-1 text-foreground",
        grande ? "text-sm font-medium" : "text-xs",
        className
      )}
    >
      <StickyNote
        className={cn("mt-0.5 shrink-0 text-muted-foreground", grande ? "size-4" : "size-3.5")}
        aria-hidden="true"
      />
      <span>
        <span className="sr-only">Nota: </span>
        {texto}
      </span>
    </p>
  );
}
