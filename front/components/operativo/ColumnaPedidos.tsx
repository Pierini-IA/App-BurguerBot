import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ColumnaPedidosProps {
  id: string;
  titulo: string;
  cantidad: number;
  /** Texto cuando la columna está vacía. */
  vacio: string;
  /** Acento de la cabecera (el color nunca es la única señal: hay título y cantidad). */
  acento?: "neutro" | "marca" | "hecho";
  /** Clase del punto de color del estado del local (ADR-017); decorativo, el título ya lo dice. */
  punto?: string;
  children: ReactNode;
}

const ACENTO = {
  neutro: "border-t-muted-foreground/50",
  marca: "border-t-primary",
  hecho: "border-t-emerald-600 dark:border-t-emerald-400",
};

/**
 * Columna de un tablero operativo (una por estado). Scrollea sola, y se puede
 * enfocar con Tab para scrollearla con el teclado.
 */
export function ColumnaPedidos({ id, titulo, cantidad, vacio, acento = "neutro", punto, children }: ColumnaPedidosProps) {
  const tituloId = `columna-${id}`;
  return (
    <div
      className={cn("flex min-h-0 snap-start flex-col rounded-2xl border border-t-4 bg-muted/60", ACENTO[acento])}
    >
      <h2 id={tituloId} className="flex flex-none items-center justify-between gap-2 px-4 py-3 text-lg font-semibold">
        <span className="inline-flex items-center gap-2">
          {punto && <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", punto)} />}
          {titulo}
        </span>
        <span
          className="inline-flex min-w-9 items-center justify-center rounded-sm bg-foreground px-2.5 py-0.5 text-base font-bold text-background tabular-nums"
          aria-hidden="true"
        >
          {cantidad}
        </span>
        <span className="sr-only">
          , {cantidad} {cantidad === 1 ? "pedido" : "pedidos"}
        </span>
      </h2>
      <div
        tabIndex={0}
        aria-labelledby={tituloId}
        role="region"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {cantidad === 0 ? <p className="px-1 py-6 text-center text-base text-muted-foreground">{vacio}</p> : children}
      </div>
    </div>
  );
}
